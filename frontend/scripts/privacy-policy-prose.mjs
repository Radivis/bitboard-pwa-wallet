/**
 * Visible text of a privacy-policy TSX module.
 *
 * Headings, paragraphs, and list items become blocks separated by a blank line.
 * JSX indentation collapses to single spaces, matching how the page renders.
 * Links keep their href. `LegalEntityFields` must be `entity={legalEntity}` and
 * is expanded with the same address lines as `legalEntityAddressLines`.
 */
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ts = require('typescript')

const BLOCK_TAGS = new Set(['h1', 'h2', 'h3', 'p'])
const CONTAINER_TAGS = new Set(['ul', 'ol'])
const INLINE_TAGS = new Set(['strong', 'em', 'code', 'span'])

export function extractPrivacyPolicyProse(sourceText, entity) {
  const sourceFile = ts.createSourceFile(
    'privacy-policy.tsx',
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )
  const policyRoot = findPolicyJsxRoot(sourceFile)
  const blocks = []
  collectBlocks(policyRoot, blocks, entity)
  if (blocks.length === 0) return ''
  return `${blocks.join('\n\n')}\n`
}

function findPolicyJsxRoot(sourceFile) {
  let policyRoot = null
  const visit = (node) => {
    if (policyRoot) return
    if (!ts.isReturnStatement(node) || !node.expression) {
      ts.forEachChild(node, visit)
      return
    }
    const expression = unwrapParentheses(node.expression)
    if (
      ts.isJsxFragment(expression) ||
      ts.isJsxElement(expression) ||
      ts.isJsxSelfClosingElement(expression)
    ) {
      policyRoot = expression
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  if (!policyRoot) {
    throw new Error('Privacy policy TSX has no JSX return')
  }
  return policyRoot
}

function unwrapParentheses(expression) {
  let current = expression
  while (ts.isParenthesizedExpression(current)) current = current.expression
  return current
}

function collectBlocks(node, blocks, entity) {
  if (ts.isJsxFragment(node)) {
    for (const child of node.children) collectBlocks(child, blocks, entity)
    return
  }
  if (ts.isJsxText(node)) {
    if (jsxTextContent(node).trim() !== '') {
      throw new Error('Unexpected text outside a paragraph, heading, or list item')
    }
    return
  }
  if (ts.isJsxExpression(node)) {
    if (node.expression) {
      throw new Error(`Unsupported JSX expression ${node.expression.getText()}`)
    }
    return
  }
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
    collectElementBlock(node, blocks, entity)
    return
  }
  throw new Error(`Unsupported JSX node ${ts.SyntaxKind[node.kind]}`)
}

function collectElementBlock(node, blocks, entity) {
  const opening = ts.isJsxElement(node) ? node.openingElement : node
  const tag = jsxTagName(opening)
  if (tag === 'LegalEntityFields') {
    appendLegalEntityBlock(node, opening, blocks, entity)
    return
  }
  if (CONTAINER_TAGS.has(tag)) {
    if (ts.isJsxSelfClosingElement(node)) return
    for (const child of node.children) collectBlocks(child, blocks, entity)
    return
  }
  if (BLOCK_TAGS.has(tag)) {
    const text = inlineText(node)
    if (text !== '') blocks.push(text)
    return
  }
  if (tag === 'li') {
    const text = inlineText(node)
    if (text !== '') blocks.push(`- ${text}`)
    return
  }
  throw new Error(`Unsupported element <${tag}>`)
}

function appendLegalEntityBlock(node, opening, blocks, entity) {
  assertLegalEntityBinding(opening)
  if (ts.isJsxElement(node)) {
    for (const child of node.children) {
      const isIgnorableWhitespace = ts.isJsxText(child) && jsxTextContent(child).trim() === ''
      const isComment = ts.isJsxExpression(child) && !child.expression
      if (isIgnorableWhitespace || isComment) continue
      throw new Error('LegalEntityFields must not have children')
    }
  }
  const lines = legalEntityProseLines(entity)
  if (lines.length > 0) blocks.push(lines.join('\n'))
}

function assertLegalEntityBinding(opening) {
  for (const attribute of opening.attributes.properties) {
    if (!ts.isJsxAttribute(attribute) || !ts.isIdentifier(attribute.name)) continue
    if (attribute.name.text !== 'entity') continue
    const initializer = attribute.initializer
    const expression = initializer && ts.isJsxExpression(initializer) ? initializer.expression : undefined
    if (expression && ts.isIdentifier(expression) && expression.text === 'legalEntity') return
    throw new Error('LegalEntityFields must be called with entity={legalEntity}')
  }
  throw new Error('LegalEntityFields must be called with entity={legalEntity}')
}

function legalEntityProseLines(entity) {
  if (entity == null) {
    throw new Error('LegalEntityFields requires entity.json from the same revision')
  }
  const name = requiredTrimmedString(entity.name, 'name')
  const email = requiredTrimmedString(entity.email, 'email')
  const addressLines = legalEntityAddressLines(entity.address)
  if (name === '' && email === '' && addressLines.length === 0) return []
  const lines = []
  if (name !== '') lines.push(name)
  lines.push(...addressLines)
  if (email !== '') lines.push(email)
  return lines
}

/** Same order as `legalEntityAddressLines` in frontend/src/legal-entity/legal-entity.ts. */
function legalEntityAddressLines(address) {
  if (address == null || typeof address !== 'object') {
    throw new Error('Legal entity address is missing')
  }
  const lines = []
  const careOf = optionalTrimmedString(address.careOf, 'careOf')
  if (careOf) lines.push(careOf)
  const street = requiredTrimmedString(address.street, 'street')
  if (street) lines.push(street)
  const postalCode = requiredTrimmedString(address.postalCode, 'postalCode')
  const locality = requiredTrimmedString(address.locality, 'locality')
  const cityLine = [postalCode, locality].filter((part) => part !== '').join(' ')
  if (cityLine) lines.push(cityLine)
  const country = optionalTrimmedString(address.country, 'country')
  if (country) lines.push(country)
  return lines
}

function requiredTrimmedString(value, fieldName) {
  if (typeof value !== 'string') {
    throw new Error(`Legal entity ${fieldName} must be a string`)
  }
  return value.trim()
}

function optionalTrimmedString(value, fieldName) {
  if (value == null) return ''
  return requiredTrimmedString(value, fieldName)
}

function inlineText(element) {
  if (ts.isJsxSelfClosingElement(element)) return ''
  const parts = element.children.map((child) => inlineFragment(child))
  return collapseWhitespace(parts.join(''))
}

function inlineFragment(node) {
  if (ts.isJsxText(node)) return jsxTextContent(node)
  if (ts.isJsxExpression(node)) return jsxExpressionText(node)
  if (ts.isJsxFragment(node)) {
    return node.children.map((child) => inlineFragment(child)).join('')
  }
  if (ts.isJsxSelfClosingElement(node)) {
    throw new Error(`Unsupported inline element <${jsxTagName(node)} />`)
  }
  if (ts.isJsxElement(node)) return inlineElementText(node)
  throw new Error(`Unsupported JSX node ${ts.SyntaxKind[node.kind]}`)
}

function inlineElementText(element) {
  const tag = jsxTagName(element.openingElement)
  const inner = element.children.map((child) => inlineFragment(child)).join('')
  if (tag === 'a') {
    const href = jsxStringAttribute(element.openingElement, 'href')
    return `${collapseWhitespace(inner)} (${href})`
  }
  if (INLINE_TAGS.has(tag)) return inner
  throw new Error(`Unsupported inline element <${tag}>`)
}

function jsxExpressionText(node) {
  const expression = node.expression
  if (!expression) return ''
  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
    return expression.text
  }
  throw new Error(`Unsupported JSX expression ${expression.getText()}`)
}

function jsxStringAttribute(opening, attributeName) {
  for (const attribute of opening.attributes.properties) {
    if (!ts.isJsxAttribute(attribute) || !ts.isIdentifier(attribute.name)) continue
    if (attribute.name.text !== attributeName) continue
    const initializer = attribute.initializer
    if (initializer && ts.isStringLiteral(initializer)) return initializer.text
    throw new Error(`Attribute ${attributeName} must be a string literal`)
  }
  throw new Error(`Missing ${attributeName} attribute`)
}

function jsxTagName(element) {
  const tagName = element.tagName
  if (!ts.isIdentifier(tagName)) {
    throw new Error(`Unsupported JSX tag ${tagName.getText()}`)
  }
  return tagName.text
}

function jsxTextContent(node) {
  // `.text` keeps the leading space TypeScript omits from getText() between tags.
  return decodeJsxText(node.text)
}

function decodeJsxText(raw) {
  return raw
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&apos;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
}

function collapseWhitespace(value) {
  let collapsed = ''
  let pendingSpace = false
  for (const character of value) {
    if (isWhitespace(character)) {
      pendingSpace = collapsed.length > 0
      continue
    }
    if (pendingSpace) collapsed += ' '
    pendingSpace = false
    collapsed += character
  }
  return collapsed
}

function isWhitespace(character) {
  return character === ' ' || character === '\n' || character === '\r' || character === '\t' || character === '\f'
}
