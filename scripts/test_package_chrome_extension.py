"""Chrome 확장 패키징 스크립트의 산출물 구성과 입력 검증 경계값을 검증한다."""
import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

SCRIPT_PATH = Path(__file__).with_name("package-chrome-extension.py")
SPEC = importlib.util.spec_from_file_location("package_extension", SCRIPT_PATH)
package_extension = importlib.util.module_from_spec(SPEC)
assert SPEC is not None and SPEC.loader is not None
SPEC.loader.exec_module(package_extension)


def create_extension_source(directory: Path) -> Path:
    """패키징에 필요한 최소 Chrome 확장 빌드 출력 디렉터리를 만든다."""
    (directory / "expo").mkdir()
    (directory / "expo" / "app.js").write_text("console.log('extension')", encoding="utf-8")
    (directory / "index.html").write_text('<script src="/expo/app.js"></script>', encoding="utf-8")
    (directory / "service-worker.js").write_text("// worker", encoding="utf-8")
    (directory / "manifest.json").write_text(
        json.dumps(
            {
                "manifest_version": 3,
                "version": "1.0.0",
                "background": {"service_worker": "service-worker.js"},
                "side_panel": {"default_path": "index.html"},
            }
        ),
        encoding="utf-8",
    )
    return directory


def run_package(source: Path, output: Path, version: str) -> None:
    with contextlib.redirect_stdout(io.StringIO()):
        package_extension.package_extension(source, output, version)


class ExtensionPackageTest(unittest.TestCase):
    def test_packages_loadable_extension_and_excludes_unrelated_artifacts(self):
        # Given: 정상 확장 파일과 함께 이전 APK·ZIP 산출물이 섞인 dist 디렉터리
        with tempfile.TemporaryDirectory() as directory:
            source = create_extension_source(Path(directory))
            (source / "old.apk").write_text("apk", encoding="utf-8")
            (source / "old.zip").write_text("previous zip", encoding="utf-8")
            output = source / "extension.zip"

            # When: 지정한 버전으로 Chrome 확장을 패키징한다
            run_package(source, output, "1.0.67")

            # Then: 허용된 확장 루트만 ZIP에 포함되고 manifest 버전이 갱신된다
            with ZipFile(output) as archive:
                self.assertIsNone(archive.testzip())
                self.assertEqual(
                    set(archive.namelist()),
                    {
                        "HOF_Chrome_Extension/manifest.json",
                        "HOF_Chrome_Extension/index.html",
                        "HOF_Chrome_Extension/service-worker.js",
                        "HOF_Chrome_Extension/expo/app.js",
                    },
                )
                manifest = json.loads(archive.read("HOF_Chrome_Extension/manifest.json"))
                self.assertEqual(manifest["version"], "1.0.67")

    def test_accepts_chrome_extension_version_boundaries(self):
        # Given: 허용 범위의 최소·최대 1~4파트 버전 문자열
        valid_versions = ["0", "0.0.0", "65535", "65535.65535.65535.65535"]
        for version in valid_versions:
            with self.subTest(version=version), tempfile.TemporaryDirectory() as directory:
                source = create_extension_source(Path(directory))
                output = source / "extension.zip"

                # When: 경계값 버전으로 패키징한다
                run_package(source, output, version)

                # Then: ZIP의 manifest.json에 해당 버전이 그대로 기록된다
                with ZipFile(output) as archive:
                    manifest = json.loads(archive.read("HOF_Chrome_Extension/manifest.json"))
                    self.assertEqual(manifest["version"], version)

    def test_rejects_invalid_version_formats_and_out_of_range_parts(self):
        # Given: 범위 초과, 5파트, 비숫자, 빈 문자열 등 잘못된 버전 문자열
        invalid_versions = [
            "65536",
            "1.0.65536",
            "1.2.3.4.5",
            "1.0.a",
            "",
            "-1.0.0",
            "1..0",
            "1.0.0-beta",
        ]
        for version in invalid_versions:
            with self.subTest(version=version), tempfile.TemporaryDirectory() as directory:
                source = create_extension_source(Path(directory))
                output = source / "extension.zip"

                # When / Then: ValueError가 발생하고 출력 ZIP은 생성되지 않는다
                with self.assertRaisesRegex(ValueError, "Chrome extension version"):
                    run_package(source, output, version)
                self.assertFalse(output.exists())

    def test_rejects_missing_service_worker_entry_point(self):
        # Given: manifest가 가리키는 service_worker 파일이 없는 디렉터리
        with tempfile.TemporaryDirectory() as directory:
            source = create_extension_source(Path(directory))
            (source / "service-worker.js").unlink()
            output = source / "extension.zip"

            # When / Then: service_worker 누락 오류로 실패한다
            with self.assertRaisesRegex(ValueError, "Missing extension entry point: service-worker.js"):
                run_package(source, output, "1.0.68")
            self.assertFalse(output.exists())

    def test_rejects_missing_side_panel_default_path(self):
        # Given: manifest가 가리키는 side_panel.default_path 파일이 없는 디렉터리
        with tempfile.TemporaryDirectory() as directory:
            source = create_extension_source(Path(directory))
            (source / "index.html").unlink()
            output = source / "extension.zip"

            # When / Then: side_panel 진입점 누락 오류로 실패한다
            with self.assertRaisesRegex(ValueError, "Missing extension entry point: index.html"):
                run_package(source, output, "1.0.68")
            self.assertFalse(output.exists())

    def test_rejects_missing_script_referenced_by_index_html(self):
        # Given: index.html이 참조하는 번들 스크립트 파일이 누락된 디렉터리
        with tempfile.TemporaryDirectory() as directory:
            source = create_extension_source(Path(directory))
            (source / "expo" / "app.js").unlink()
            output = source / "extension.zip"

            # When / Then: 누락된 스크립트 경로와 함께 실패한다
            with self.assertRaisesRegex(ValueError, "Missing extension script: /expo/app.js"):
                run_package(source, output, "1.0.68")
            self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()
