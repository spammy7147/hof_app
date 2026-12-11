import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const themeFile = path.join(app, 'src/main/styles/theme.ts');
const spacing = /^(?:padding|margin)(?:Top|Bottom|Left|Right|Start|End|Horizontal|Vertical)?$|^(?:gap|rowGap|columnGap)$/;
const colorProp = /^(?:color|colors|background|border|borderTop|borderBottom|borderLeft|borderRight|outline|boxShadow|textShadow|fill|stroke)$|(?:Color|Tint)$/;
const rawColor = /(?:^|[\s,:(])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?=$|[\s,;)'"}])|\brgba?\s*\(/i;
const standaloneRawColor = /^\s*#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\s*$/;
const rgbCallColor = /\brgba?\s*\(\s*\d/i;
const cssColonHexColor = /:\s*#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?=$|[\s,;)'"}])/i;
const cssRawColor = /(?:color|background(?:-color)?|border(?:-(?:top|bottom|left|right))?(?:-color)?|outline(?:-color)?|box-shadow|text-shadow|fill|stroke)\s*:[^;{}]*(?:#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?=$|[\s,;)'"}])|\brgba?\s*\()/i;
const cssHeavyFontWeight = /\bfont-weight\s*:\s*(?:800|900)\b/i;
const heavyFontWeight = /^(?:800|900)$/;
const heavyFontWeightMessage = 'fontWeight: theme.fontWeight 토큰(400~700)을 사용하세요. 800/900은 금지입니다.';
const spacingConflicts = [
  ['padding', ['paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight', 'paddingStart', 'paddingEnd', 'paddingHorizontal', 'paddingVertical']],
  ['paddingVertical', ['paddingTop', 'paddingBottom']],
  ['paddingHorizontal', ['paddingLeft', 'paddingRight', 'paddingStart', 'paddingEnd']],
  ['margin', ['marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginStart', 'marginEnd', 'marginHorizontal', 'marginVertical']],
  ['marginVertical', ['marginTop', 'marginBottom']],
  ['marginHorizontal', ['marginLeft', 'marginRight', 'marginStart', 'marginEnd']],
];

function colorToken(node, names) {
  if (!node) return undefined;
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
    return colorToken(node.expression, names);
  }
  if (ts.isConditionalExpression(node)) {
    return colorToken(node.whenTrue, names) ?? colorToken(node.whenFalse, names);
  }
  if (ts.isBinaryExpression(node)) {
    return colorToken(node.left, names) ?? colorToken(node.right, names);
  }
  if (!ts.isPropertyAccessExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined;
  const { expression: owner, name: palette } = node.expression;
  return ts.isIdentifier(owner) && owner.text === 'theme' && palette.text === 'colors' && names.includes(node.name.text)
    ? node.name.text
    : undefined;
}

function isThinDecoration(properties) {
  const size = (name) => {
    const value = properties.get(name)?.initializer;
    return value && ts.isNumericLiteral(value) ? Number(value.text) : Infinity;
  };
  const height = size('height');
  const width = size('width');
  // Insertion lines, progress bars and status dots carry no foreground.
  return !properties.has('color') && (height <= 5 || width <= 5 || (height <= 8 && width <= 8));
}

function hasGeneralRawColor(text) {
  return standaloneRawColor.test(text) || rgbCallColor.test(text) || cssRawColor.test(text) || cssColonHexColor.test(text);
}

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

function isInside(node, ancestors) {
  let current = node;
  while (current) {
    if (ancestors.has(current)) return true;
    current = current.parent;
  }
  return false;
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
  const compactSwitchNames = new Set(['CompactSwitch']);
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const binding of bindings.elements) {
      if (binding.propertyName?.text === 'CompactSwitch') compactSwitchNames.add(binding.name.text);
    }
  }
  const checkedColorSubtrees = new Set();
  const report = (node, message) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    violations.push(`${path.relative(app, file)}:${line + 1} ${message}`);
  };
  function visit(node) {
    if (ts.isObjectLiteralExpression(node)) {
      const propNodes = new Map();
      for (const prop of node.properties) {
        if (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)) {
          const propName = prop.name.getText(source).replace(/['"]/g, '');
          propNodes.set(propName, prop);
        }
      }
      const fill = propNodes.get('backgroundColor');
      const token = colorToken(fill?.initializer, ['primary', 'danger']);
      if (token && !isThinDecoration(propNodes)) {
        report(fill, `backgroundColor: 솔리드 채움에는 theme.colors.${token}Fill을 사용하세요.`);
      }
      for (const [shortName, longNames] of spacingConflicts) {
        if (!propNodes.has(shortName)) continue;
        for (const longName of longNames) {
          if (propNodes.has(longName)) {
            report(propNodes.get(longName), `${shortName} + ${longName}: 간격의 shorthand와 longhand를 함께 지정하지 마세요.`);
          }
        }
      }
    }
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
      if (name === 'borderLeftWidth' && !(ts.isNumericLiteral(value) && Number(value.text) === 0)) {
        report(node, 'borderLeftWidth: 왼쪽 강조 테두리는 금지입니다.');
      }
      if (name === 'adjustsFontSizeToFit' && value.kind !== ts.SyntaxKind.FalseKeyword) {
        report(node, 'adjustsFontSizeToFit: 글자 자동 축소는 금지입니다.');
      }
      if (colorProp.test(name) && hasRawColor(value)) {
        checkedColorSubtrees.add(value);
        report(node, `${name}: 원시 색상 대신 theme.colors 토큰을 사용하세요.`);
      }
    }
    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(source);
      if (name === 'adjustsFontSizeToFit') {
        const disabled = node.initializer && ts.isJsxExpression(node.initializer)
          && node.initializer.expression?.kind === ts.SyntaxKind.FalseKeyword;
        if (!disabled) report(node, 'adjustsFontSizeToFit: 글자 자동 축소는 금지입니다.');
      }
      if (node.initializer) {
        if (ts.isStringLiteral(node.initializer)) {
          if (name === 'fontWeight' && hasHeavyFontWeight(node.initializer)) report(node, heavyFontWeightMessage);
          if (colorProp.test(name) && hasRawColor(node.initializer)) {
            checkedColorSubtrees.add(node.initializer);
            report(node, `${name}: 원시 색상 대신 theme.colors 토큰을 사용하세요.`);
          }
        } else if (ts.isJsxExpression(node.initializer)) {
          const value = node.initializer.expression;
          if (name === 'trackColor' && value && ts.isObjectLiteralExpression(value)
            && compactSwitchNames.has(node.parent.parent.tagName.getText(source))) {
            const onTrack = value.properties.find(prop => ts.isPropertyAssignment(prop)
              && prop.name.getText(source).replace(/['"]/g, '') === 'true');
            if (colorToken(onTrack?.initializer, ['primary'])) {
              report(node, 'CompactSwitch trackColor: 기본 theme.colors.primaryFill을 사용하세요.');
            }
          }
          if (name === 'allowFontScaling' && value?.kind === ts.SyntaxKind.FalseKeyword) report(node, '기기 글자 확대를 유지하세요.');
          if (name === 'maxFontSizeMultiplier' && value && ts.isNumericLiteral(value) && Number(value.text) === 1) report(node, '글자 확대를 1배로 제한하지 마세요.');
          if (name === 'fontWeight' && hasHeavyFontWeight(value)) report(node, heavyFontWeightMessage);
          if (colorProp.test(name) && hasRawColor(value)) {
            checkedColorSubtrees.add(value);
            report(node, `${name}: 원시 색상 대신 theme.colors 토큰을 사용하세요.`);
          }
        }
      }
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left)) {
      const name = node.left.name.getText(source);
      if (name === 'fontWeight' && hasHeavyFontWeight(node.right)) report(node, heavyFontWeightMessage);
      if (colorProp.test(name) && hasRawColor(node.right)) {
        checkedColorSubtrees.add(node.right);
        report(node, `${name}: 원시 색상 대신 theme.colors 토큰을 사용하세요.`);
      }
      if (name === 'textContent' || name === 'cssText') {
        const cssStrings = extractCssStrings(node.right);
        if (cssStrings.some(text => cssRawColor.test(text))) {
          checkedColorSubtrees.add(node.right);
          report(node, `${name}: CSS 원시 색상 대신 theme.colors 토큰을 사용하세요.`);
        }
        if (cssStrings.some(text => cssHeavyFontWeight.test(text))) report(node, heavyFontWeightMessage);
      }
    }
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      && !isInside(node, checkedColorSubtrees)
      && !ts.isImportDeclaration(node.parent)
      && !ts.isExportDeclaration(node.parent)) {
      if (hasGeneralRawColor(node.text)) {
        report(node, '원시 색상 대신 theme.colors 토큰을 사용하세요.');
      }
    }
    if (ts.isTemplateExpression(node) && !isInside(node, checkedColorSubtrees)) {
      const combined = node.head.text + node.templateSpans.map(span => `__EXPR__${span.literal.text}`).join('');
      if (hasGeneralRawColor(combined) || hasGeneralRawColor(node.head.text) || node.templateSpans.some(span => hasGeneralRawColor(span.literal.text))) {
        checkedColorSubtrees.add(node);
        report(node, '원시 색상 대신 theme.colors 토큰을 사용하세요.');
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
