import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const themeFile = path.join(app, 'src/main/styles/theme.ts');
const spacing = /^(?:padding|margin)(?:Top|Bottom|Left|Right|Start|End|Horizontal|Vertical)?$|^(?:gap|rowGap|columnGap)$/;
const colorProp = /^(?:color|colors|background|border|borderTop|borderBottom|borderLeft|borderRight|outline|boxShadow|textShadow|fill|stroke)$|(?:Color|Tint)$/;
const rawColor = /(?:^|[\s,:(])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?=$|[\s,;)'"}])|\brgba?\s*\(/i;
const cssRawColor = /(?:color|background(?:-color)?|border(?:-(?:top|bottom|left|right))?(?:-color)?|outline(?:-color)?|box-shadow|text-shadow|fill|stroke)\s*:[^;{}]*(?:#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?=$|[\s,;)'"}])|\brgba?\s*\()/i;
const cssHeavyFontWeight = /\bfont-weight\s*:\s*(?:800|900)\b/i;
const heavyFontWeight = /^(?:800|900)$/;
const heavyFontWeightMessage = 'fontWeight: theme.fontWeight 토큰(400~700)을 사용하세요. 800/900은 금지입니다.';

function hasRawColor(node) {
  if (!node) return false;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return rawColor.test(node.text);
  if (ts.isTemplateExpression(node)) {
    return rawColor.test(node.head.text) || node.templateSpans.some(span => hasRawColor(span.expression) || rawColor.test(span.literal.text));
  }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
    return hasRawColor(node.expression);
  }
  if (ts.isConditionalExpression(node)) return hasRawColor(node.whenTrue) || hasRawColor(node.whenFalse);
  if (ts.isBinaryExpression(node)) return hasRawColor(node.left) || hasRawColor(node.right);
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.some(prop => ts.isPropertyAssignment(prop) && hasRawColor(prop.initializer));
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.some(element => hasRawColor(element));
  return false;
}

function hasHeavyFontWeight(node) {
  if (!node) return false;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isNumericLiteral(node)) {
    return heavyFontWeight.test(node.text.trim());
  }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
    return hasHeavyFontWeight(node.expression);
  }
  if (ts.isConditionalExpression(node)) return hasHeavyFontWeight(node.whenTrue) || hasHeavyFontWeight(node.whenFalse);
  if (ts.isBinaryExpression(node)) return hasHeavyFontWeight(node.left) || hasHeavyFontWeight(node.right);
  return false;
}

function extractCssStrings(node) {
  if (!node) return [];
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node)) {
    const body = node.head.text + node.templateSpans.map(span => {
      const inner = extractCssStrings(span.expression).join(' ');
      return `${inner || '__EXPR__'}${span.literal.text}`;
    }).join('');
    return [body];
  }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
    return extractCssStrings(node.expression);
  }
  if (ts.isConditionalExpression(node)) return [...extractCssStrings(node.whenTrue), ...extractCssStrings(node.whenFalse)];
  if (ts.isBinaryExpression(node)) return [...extractCssStrings(node.left), ...extractCssStrings(node.right)];
  return [];
}

function filesIn(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? filesIn(file) : /\.[jt]sx?$/.test(file) ? [file] : [];
  });
}

const files = process.argv.slice(2).length ? process.argv.slice(2).map(file => path.resolve(file)) : filesIn(path.join(app, 'src/main'));
const violations = [];
for (const file of files) {
  if (file === themeFile) continue;
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const report = (node, message) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    violations.push(`${path.relative(app, file)}:${line + 1} ${message}`);
  };
  function visit(node) {
    if (ts.isPropertyAssignment(node)) {
      const name = node.name.getText(source).replace(/['"]/g, '');
      const value = node.initializer;
      const numeric = ts.isNumericLiteral(value) || (ts.isPrefixUnaryExpression(value) && ts.isNumericLiteral(value.operand));
      const pixels = ts.isStringLiteral(value) && /-?\d+(?:\.\d+)?px/.test(value.text);
      if ((numeric || pixels) && (name === 'fontSize' || name === 'lineHeight' || (spacing.test(name) && value.getText(source) !== '0'))) {
        report(node, `${name}: 공통 theme 토큰을 사용하세요.`);
      }
      if (name === 'scale' && ts.isNumericLiteral(value) && Number(value.text) !== 1) report(node, '화면 축소는 실제 크기·여백 토큰으로 구현하세요.');
      if (name === 'fontWeight' && hasHeavyFontWeight(value)) report(node, heavyFontWeightMessage);
      if (colorProp.test(name) && hasRawColor(value)) report(node, `${name}: 원시 색상 대신 theme.colors 토큰을 사용하세요.`);
    }
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(source);
      if (ts.isStringLiteral(node.initializer)) {
        if (name === 'fontWeight' && hasHeavyFontWeight(node.initializer)) report(node, heavyFontWeightMessage);
        if (colorProp.test(name) && hasRawColor(node.initializer)) report(node, `${name}: 원시 색상 대신 theme.colors 토큰을 사용하세요.`);
      } else if (ts.isJsxExpression(node.initializer)) {
        const value = node.initializer.expression;
        if (name === 'allowFontScaling' && value?.kind === ts.SyntaxKind.FalseKeyword) report(node, '기기 글자 확대를 유지하세요.');
        if (name === 'maxFontSizeMultiplier' && value && ts.isNumericLiteral(value) && Number(value.text) === 1) report(node, '글자 확대를 1배로 제한하지 마세요.');
        if (name === 'fontWeight' && hasHeavyFontWeight(value)) report(node, heavyFontWeightMessage);
        if (colorProp.test(name) && hasRawColor(value)) report(node, `${name}: 원시 색상 대신 theme.colors 토큰을 사용하세요.`);
      }
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left)) {
      const name = node.left.name.getText(source);
      if (name === 'fontWeight' && hasHeavyFontWeight(node.right)) report(node, heavyFontWeightMessage);
      if (colorProp.test(name) && hasRawColor(node.right)) report(node, `${name}: 원시 색상 대신 theme.colors 토큰을 사용하세요.`);
      if (name === 'textContent' || name === 'cssText') {
        const cssStrings = extractCssStrings(node.right);
        if (cssStrings.some(text => cssRawColor.test(text))) report(node, `${name}: CSS 원시 색상 대신 theme.colors 토큰을 사용하세요.`);
        if (cssStrings.some(text => cssHeavyFontWeight.test(text))) report(node, heavyFontWeightMessage);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

if (violations.length) {
  console.error(violations.slice(0, 40).join('\n'));
  console.error(`최대 밀도 디자인 기준 위반 ${violations.length}건`);
  process.exitCode = 1;
} else {
  console.log(`최대 밀도 디자인 기준 확인: ${files.length}개 파일`);
}
