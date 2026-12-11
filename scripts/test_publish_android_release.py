"""SSH 내부 APK 게시 스크립트의 요청 보존, 실패 전파, 입력 검증 경계를 검사한다."""
import contextlib
import importlib.util
import io
import json
import os
import shlex
import shutil
import subprocess
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

APP_ROOT = Path(__file__).resolve().parent.parent
SCRIPT_PATH = Path(__file__).with_name("publish-android-release.py")
SPEC = importlib.util.spec_from_file_location("publish_android_release", SCRIPT_PATH)
publish_android_release = importlib.util.module_from_spec(SPEC)
assert SPEC is not None and SPEC.loader is not None
SPEC.loader.exec_module(publish_android_release)

SAMPLE_PAYLOAD = {
    "versionCode": 41,
    "versionName": "1.0.41",
    "fileName": "hof-41.apk",
    "fileSize": 1234,
    "sha256": "a" * 64,
    "gitRevision": "b" * 40,
    "jenkinsBuild": 41,
}
SAMPLE_TOKEN = 'fixture-only-token-"-\\'
REQUIRED_SSH_OPTIONS = [
    "IdentitiesOnly=yes",
    "BatchMode=yes",
    "StrictHostKeyChecking=yes",
    "UserKnownHostsFile=/fixture/known_hosts",
    "ConnectTimeout=10",
]


def base_env(url: str, token: str = SAMPLE_TOKEN) -> dict[str, str]:
    return {
        "HOF_RELEASE_PUBLISH_TOKEN": token,
        "BACKEND_RELEASE_PUBLISH_URL": url,
        "DEPLOY_TARGET": "spammy@192.0.2.202",
        "SSH_KEY_FILE": "/fixture/key",
        "SSH_KNOWN_HOSTS_FILE": "/fixture/known_hosts",
    }


@contextlib.contextmanager
def local_release_server(response_status: int):
    """원격 curl 요청을 수신하는 로컬 HTTP 스텁 서버를 기동한다."""
    received: list[dict[str, object]] = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(length)
            received.append(
                {
                    "path": self.path,
                    "body": json.loads(body),
                    "token": self.headers.get("X-HOF-Release-Token"),
                    "type": self.headers.get("Content-Type"),
                }
            )
            self.send_response(response_status)
            self.end_headers()
            self.wfile.write(b'{"published":true}')

        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}/internal/app-releases/android", received
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


class AndroidReleasePublishingTest(unittest.TestCase):
    def _run_with_ssh_transport(
        self,
        *,
        url: str,
        payload_text: str,
        token: str = SAMPLE_TOKEN,
        ssh_fail: bool = False,
    ) -> tuple[int, str, str, list[list[str]]]:
        real_curl = shutil.which("curl")
        self.assertIsNotNone(real_curl, "curl executable is required to verify --config - transport")
        assert real_curl is not None

        real_subprocess_run = subprocess.run
        ssh_calls: list[list[str]] = []
        remote_outputs: list[str] = []

        def fake_subprocess_run(command, *, input=b""):
            ssh_calls.append(list(command))
            if ssh_fail:
                return subprocess.CompletedProcess(command, 255)
            remote_args = shlex.split(command[-1])
            self.assertEqual(remote_args[0], "curl")
            self.assertIn("--config", remote_args)
            completed = real_subprocess_run(
                [real_curl, *remote_args[1:]],
                input=input,
                capture_output=True,
                timeout=15,
            )
            remote_outputs.append(completed.stdout.decode("utf-8", errors="replace"))
            remote_outputs.append(completed.stderr.decode("utf-8", errors="replace"))
            return completed

        stdout = io.StringIO()
        stderr = io.StringIO()
        with (
            mock.patch.dict(os.environ, base_env(url, token), clear=False),
            mock.patch.object(sys, "stdin", io.StringIO(payload_text)),
            mock.patch.object(publish_android_release.subprocess, "run", side_effect=fake_subprocess_run),
            contextlib.redirect_stdout(stdout),
            contextlib.redirect_stderr(stderr),
        ):
            exit_code = publish_android_release.main()
        combined_stdout = stdout.getvalue() + "".join(remote_outputs[0::2])
        combined_stderr = stderr.getvalue() + "".join(remote_outputs[1::2])
        return exit_code, combined_stdout, combined_stderr, ssh_calls

    def test_publishes_release_metadata_over_ssh_with_stdin_token(self):
        # Given: 정상 응답(200)을 반환하는 백엔드와 따옴표·백슬래시가 포함된 게시 토큰
        with local_release_server(200) as (url, received):
            # When: publish-android-release.py를 실행해 SSH 내부 curl로 게시한다
            exit_code, stdout, stderr, ssh_calls = self._run_with_ssh_transport(
                url=url,
                payload_text=json.dumps(SAMPLE_PAYLOAD),
            )

        # Then: 종료 코드 0, 엄격한 SSH 옵션 사용, 토큰 비노출, 요청 본문·헤더·경로가 보존된다
        self.assertEqual(exit_code, 0)
        self.assertEqual(len(ssh_calls), 1)
        self.assertEqual(ssh_calls[0][0], "ssh")
        for option in REQUIRED_SSH_OPTIONS:
            self.assertIn(option, ssh_calls[0])
        self.assertNotIn(SAMPLE_TOKEN, " ".join(ssh_calls[0]))
        self.assertNotIn(SAMPLE_TOKEN, stdout)
        self.assertNotIn(SAMPLE_TOKEN, stderr)
        self.assertEqual(
            received,
            [
                {
                    "path": "/internal/app-releases/android",
                    "body": SAMPLE_PAYLOAD,
                    "token": SAMPLE_TOKEN,
                    "type": "application/json",
                }
            ],
        )

    def test_propagates_remote_curl_failure_when_backend_rejects_publish(self):
        # Given: 500 오류를 반환하는 백엔드
        with local_release_server(500) as (url, received):
            # When: SSH 내부 curl이 게시 요청을 전송한다
            exit_code, stdout, stderr, ssh_calls = self._run_with_ssh_transport(
                url=url,
                payload_text=json.dumps(SAMPLE_PAYLOAD),
            )

        # Then: curl --fail 종료 코드(22)를 전파하고 토큰은 출력·인수에 남기지 않는다
        self.assertEqual(exit_code, 22)
        self.assertEqual(len(ssh_calls), 1)
        self.assertEqual(len(received), 1)
        self.assertNotIn(SAMPLE_TOKEN, " ".join(ssh_calls[0]))
        self.assertNotIn(SAMPLE_TOKEN, stdout)
        self.assertNotIn(SAMPLE_TOKEN, stderr)

    def test_propagates_ssh_connection_failure_without_reaching_backend(self):
        # Given: SSH 연결이 종료 코드 255로 실패하는 환경
        with local_release_server(200) as (url, received):
            # When: 게시를 시도한다
            exit_code, stdout, stderr, ssh_calls = self._run_with_ssh_transport(
                url=url,
                payload_text=json.dumps(SAMPLE_PAYLOAD),
                ssh_fail=True,
            )

        # Then: SSH 종료 코드 255를 그대로 전파하고 백엔드 요청은 전송되지 않는다
        self.assertEqual(exit_code, 255)
        self.assertEqual(len(ssh_calls), 1)
        self.assertEqual(received, [])
        self.assertNotIn(SAMPLE_TOKEN, " ".join(ssh_calls[0]))
        self.assertNotIn(SAMPLE_TOKEN, stdout)
        self.assertNotIn(SAMPLE_TOKEN, stderr)

    def test_rejects_control_characters_and_empty_token_with_exit_code_2(self):
        # Given: 빈 토큰 또는 토큰·URL에 제어 문자가 포함된 경계 입력
        invalid_cases = [
            ("empty token", "", "http://127.0.0.1:8080/internal/app-releases/android"),
            ("newline in token", "valid-token\nheader = X-Injected: 1", "http://127.0.0.1:8080/internal/app-releases/android"),
            ("carriage return in token", "valid-token\r", "http://127.0.0.1:8080/internal/app-releases/android"),
            ("unit separator in token", "valid-token\x1f", "http://127.0.0.1:8080/internal/app-releases/android"),
            ("DEL in token", "valid-token\x7f", "http://127.0.0.1:8080/internal/app-releases/android"),
            ("newline in url", SAMPLE_TOKEN, "http://127.0.0.1:8080/internal\n--output /tmp/x"),
            ("tab in url", SAMPLE_TOKEN, "http://127.0.0.1:8080/\tinternal"),
            ("DEL in url", SAMPLE_TOKEN, "http://127.0.0.1:8080/internal\x7f"),
        ]
        for label, token, url in invalid_cases:
            with self.subTest(case=label):
                stderr = io.StringIO()
                with (
                    mock.patch.dict(os.environ, base_env(url, token), clear=False),
                    mock.patch.object(sys, "stdin", io.StringIO(json.dumps(SAMPLE_PAYLOAD))),
                    mock.patch.object(publish_android_release.subprocess, "run") as run_mock,
                    contextlib.redirect_stderr(stderr),
                ):
                    # When: 입력 검증을 실행한다
                    exit_code = publish_android_release.main()

                # Then: 종료 코드 2로 거절하고 SSH를 호출하지 않는다
                self.assertEqual(exit_code, 2)
                self.assertIn("올바르지 않습니다", stderr.getvalue())
                run_mock.assert_not_called()

    def test_rejects_missing_required_environment_variables_with_exit_code_2(self):
        # Given: 필수 환경변수 중 하나가 누락된 환경
        required_keys = [
            "HOF_RELEASE_PUBLISH_TOKEN",
            "BACKEND_RELEASE_PUBLISH_URL",
            "SSH_KEY_FILE",
            "SSH_KNOWN_HOSTS_FILE",
            "DEPLOY_TARGET",
        ]
        for missing_key in required_keys:
            with self.subTest(missing=missing_key):
                env = base_env("http://127.0.0.1:8080/internal/app-releases/android")
                del env[missing_key]
                stderr = io.StringIO()
                with (
                    mock.patch.dict(os.environ, env, clear=True),
                    mock.patch.object(sys, "stdin", io.StringIO(json.dumps(SAMPLE_PAYLOAD))),
                    mock.patch.object(publish_android_release.subprocess, "run") as run_mock,
                    contextlib.redirect_stderr(stderr),
                ):
                    # When: 필수 환경변수 없이 실행한다
                    exit_code = publish_android_release.main()

                # Then: 종료 코드 2를 반환하고 SSH를 실행하지 않는다
                self.assertEqual(exit_code, 2)
                self.assertIn("올바르지 않습니다", stderr.getvalue())
                run_mock.assert_not_called()

    def test_rejects_malformed_json_stdin_with_exit_code_2(self):
        # Given: 비어 있거나 문법이 깨진 JSON 표준 입력
        malformed_inputs = ["", "{invalid", '{"versionCode": 41']
        env = dict(os.environ, **base_env("http://127.0.0.1:8080/internal/app-releases/android"))
        for bad_stdin in malformed_inputs:
            with self.subTest(stdin=bad_stdin):
                # When: 실제 CLI 프로세스로 스크립트를 실행한다
                result = subprocess.run(
                    [sys.executable, str(SCRIPT_PATH)],
                    input=bad_stdin,
                    env=env,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    timeout=10,
                )

                # Then: 종료 코드 2와 함께 오류 메시지를 stderr로 출력한다
                self.assertEqual(result.returncode, 2)
                self.assertIn("올바르지 않습니다", result.stderr)

    def test_jenkinsfile_invokes_publish_script_with_release_metadata_fields(self):
        # Given: Jenkinsfile 파이프라인 정의
        jenkinsfile = (APP_ROOT / "Jenkinsfile").read_text(encoding="utf-8")

        # Then: Publish APK 단계가 scripts/publish-android-release.py를 호출하고 필수 메타데이터 필드를 전달한다
        self.assertRegex(jenkinsfile, r"python3\s+scripts/publish-android-release\.py")
        for field in ("versionCode", "versionName", "fileName", "fileSize", "sha256", "gitRevision", "jenkinsBuild"):
            self.assertIn(f'"{field}"', jenkinsfile)


if __name__ == "__main__":
    unittest.main()
