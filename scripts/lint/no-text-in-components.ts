// AC-44: all interface text lives in web/src/i18n/. This rule reports text written anywhere else in
// web/src, in .vue and in .ts files. How strict it is depends on where a string ends up:
//
//   shown    Any letter is reported. Between tags, in {{ }}, v-text and v-html, in attributes for
//            text, and in calls that put text on the page, such as setText('Open').
//   label    Sentences, and single words with a capital. Everything else in a template, and in a
//            script what is given to a name for text, such as "const title = 'Search'".
//   other    Sentences only (see isSentence in text.ts). The rest of a script.
//   ignored  Never text: comparisons, keys for t(), types, classes, styles, selectors, messages of
//            errors and of the console.
//
// NAMING RULE. A property or variable whose name ends in one of the words in "textWords" holds text:
// buttonText, empty-message, statusLabels. Name the properties of components this way.
//
// It cannot see the following, so reviewers look for it:
//   - One word in lower case, or in capitals only, outside "shown".
//   - One capitalised word in a script under a name that does not follow the naming rule, such as
//     { id: 'fast', name: 'Fast' } or "const badge = computed(() => (open ? 'Open' : 'Closed'))".
//     Station statuses and filter names are such words.
//   - Anything, also whole sentences, under a name that ends in one of "technicalWords", such as
//     type="Fast charger", "const accept = 'Yes, use my location'", values, filter, key and url.
//   - Outside "shown", also under a name for text:
//       a number with a unit or name that is not written like a word: `${n} kW`, '60 kW DC'
//       a name with capitals or digits inside it next to one or two words: 'CCS2 connector',
//       '© OpenStreetMap contributors', 'AC/DC EV2go Type2'
//       one word in lower case before a value: `card ${x}`, `updated ${date}`
//       one word joined with +, because each string is read alone: n + ' chargers'
//   - The message of an Error that is shown later.
//   - Text in index.html, in CSS, or from another package.
//
// It refuses some valid code. Change the code as shown. Do not add exceptions here for it:
//   super('The API answered ...') in an Error class    pass the message in: new ApiError('...')
//   new DOMException('Stopped by the user')            new Error('...'), or a name such as 'AbortError'
//   Symbol('map context')                              Symbol('mapContext')
//   const cls = 'card active'                          const cardClass = 'card active'
//   'Open Font' outside a name for fonts               const mapFont = 'Open Font'
//   map.on('click', 'station layer', show)             'station-layer', also for storage keys and
//                                                      the names of events
//   <option value="Type 2">                            a code without spaces: value="type-2"
//   list.includes('Fast') in a template                a code in lower case, or a constant
//   <BaseIcon name="Search" />, variant="Primary"      name="search", variant="primary"
import type { Rule } from 'eslint';
import type { AST } from 'vue-eslint-parser';
import { hasLetter, hole, isCapitalised, isSentence } from './text.ts';

type Level = 'shown' | 'label' | 'other' | 'ignored';
type NameKind = 'text' | 'technical' | 'unknown';

// The template and the script have different node types with the same form, so this reads both.
interface Node {
  type: string;
  parent?: Node | null;
  loc: AST.Node['loc'];
  [field: string]: unknown;
}

const words = (list: string): Set<string> => new Set(list.split(' '));

const textWords = words(
  'alt caption content copy description error headline heading help hint html label legend message ' +
    'note notice placeholder prompt subtitle summary text title tooltip warning',
);
const textNames = words('aria-roledescription aria-valuetext srcdoc text-field');
const technicalWords = words(
  'accept allow autocomplete class classes d filter font for headers href id ids is key media part ' +
    'path pattern ping points ref rel role sandbox selector sizes slot src srcset style styles to ' +
    'transform transition type url values viewbox',
);
const technicalNames = words(
  'aria-controls aria-details aria-flowto aria-owns aria-errormessage aria-relevant ' +
    'preserve-aspect-ratio',
);

const kebab = (name: string): string =>
  name
    .replace(/([a-z\d])([A-Z])/g, '$1-$2')
    .replace(/[_\s]+/g, '-')
    .toLowerCase();

function kindOfName(name: string): NameKind {
  const full = kebab(name);
  if (textNames.has(full)) return 'text';
  if (technicalNames.has(full) || /^aria-.*by$/.test(full)) return 'technical';
  const parts = full.split('-').filter(Boolean);
  // titleFor(status) is named after the title.
  if (parts.length > 1 && /^(for|of|from)$/.test(parts.at(-1) ?? '')) parts.pop();
  const last = parts.at(-1) ?? '';
  if (technicalWords.has(last)) return 'technical';
  if (textWords.has(last) || textWords.has(last.replace(/s$/, ''))) return 'text';
  return parts.some((part) => /^(class|font|fonts)$/.test(part)) ? 'technical' : 'unknown';
}

// The value of these inputs is not shown, or is not text.
const inputsWithoutText = words(
  'checkbox color date datetime-local file hidden month number radio range time week',
);

function kindOfAttribute(element: AST.VElement | undefined, name: string): NameKind {
  if (name === 'value' && /^(input|textarea)$/.test(element?.rawName ?? '')) {
    const type = element?.startTag.attributes.find(
      (attribute): attribute is AST.VAttribute =>
        !attribute.directive && attribute.key.name === 'type',
    );
    return inputsWithoutText.has(type?.value?.value ?? '') ? 'technical' : 'text';
  }
  return kindOfName(name);
}

const translators = words('t $t te $te tm $tm rt $rt');
/** What these are given is what they return. */
const passThrough = words(
  'String at computed concat filter find flatMap freeze join map markRaw reactive readonly ref ' +
    'shallowReactive shallowRef slice toRef',
);
const technicalCalls = words(
  '$emit addEventListener closest emit getContext getPropertyValue matchMedia matches ' +
    'querySelector querySelectorAll removeEventListener setProperty',
);
/** The arguments, counted from 0, that these put on the page. */
const showing: Record<string, (index: number, count: number) => boolean> = {
  alert: () => true,
  append: (_index, count) => count === 1,
  confirm: () => true,
  createTextNode: () => true,
  h: (index) => index > 0,
  insertAdjacentHTML: (index) => index === 1,
  insertAdjacentText: (index) => index === 1,
  prepend: (_index, count) => count === 1,
  prompt: () => true,
  setHTML: () => true,
  setText: () => true,
};

const stringOf = (node: Node | undefined): string | undefined =>
  node?.type === 'Literal' && typeof node.value === 'string' ? node.value : undefined;

/** The name of a variable, a property or a function. For message.value it is "message". */
function nameOf(node: Node | null | undefined): string {
  switch (node?.type) {
    case 'Identifier':
    case 'PrivateIdentifier':
      return node.name as string;
    case 'Literal':
      return String(node.value);
    case 'MemberExpression': {
      const property = node.computed
        ? stringOf(node.property as Node)
        : nameOf(node.property as Node);
      return property === undefined || property === 'value'
        ? nameOf(node.object as Node)
        : property;
    }
    case 'ChainExpression':
    case 'TSNonNullExpression':
      return nameOf(node.expression as Node);
    default:
      return '';
  }
}

const isFunction = (node: Node): boolean => /Function/.test(node.type) && !/^TS/.test(node.type);

/** Finds out where the value of a string ends up, by walking up from it. */
function levelOf(start: Node, inTemplate: boolean): Level {
  // True once the value has gone through something unknown, such as format('...').
  let indirect = false;
  // Outside a template nothing below a name is stricter than this.
  const rest: Level = inTemplate ? 'label' : 'other';
  const byName = (kind: NameKind): Level => {
    if (kind === 'technical') return 'ignored';
    return kind === 'text' && !indirect ? 'label' : rest;
  };

  for (let node = start, up = node.parent; up; node = up, up = node.parent) {
    switch (up.type) {
      case 'ImportDeclaration':
      case 'ImportExpression':
      case 'ImportAttribute':
      case 'ExportAllDeclaration':
      case 'ExportNamedDeclaration':
      case 'TSLiteralType':
      case 'TSExternalModuleReference':
        return 'ignored';
      case 'ExpressionStatement':
        if (typeof up.directive === 'string') return 'ignored';
        if (up.parent?.type === 'VOnExpression') break;
        return rest;
      case 'SwitchCase':
        if (up.test === node) return 'ignored';
        break;
      case 'BinaryExpression':
        if (up.operator !== '+') return 'ignored';
        break;
      case 'ConditionalExpression':
        if (up.test === node) indirect = true;
        break;
      case 'MemberExpression':
        if (up.property === node) return 'ignored';
        break;
      case 'CallExpression':
      case 'NewExpression': {
        if (up.callee === node) break;
        const callee = up.callee as Node;
        const name = nameOf(callee);
        const args = up.arguments as Node[];
        const index = args.indexOf(node);
        if (translators.has(name) && index === 0) return 'ignored';
        if (technicalCalls.has(name)) return 'ignored';
        // Messages for developers. showError('...') is not one: it starts with a small letter.
        if (/^([A-Z]\w*)?Error$/.test(name) && callee.type === 'Identifier') return 'ignored';
        if (callee.type === 'MemberExpression') {
          const object = nameOf(callee.object as Node);
          if (object === 'console' || object === 'classList') return 'ignored';
        }
        if (name === 'setAttribute') {
          if (index === 0) return 'ignored';
          const kind = kindOfName(stringOf(args[0]) ?? '');
          return kind === 'technical' ? 'ignored' : kind === 'text' ? 'shown' : rest;
        }
        if (Object.hasOwn(showing, name) && !indirect && showing[name]?.(index, args.length)) {
          return 'shown';
        }
        if (!passThrough.has(name)) indirect = true;
        break;
      }
      case 'Property': {
        if (up.key === node) return 'ignored';
        // The keys of { open: 'Open' }[status] are values of status, not names of text.
        const lookup = up.parent?.parent;
        if (lookup?.type === 'MemberExpression' && lookup.object === up.parent) break;
        const kind = up.computed ? 'unknown' : kindOfName(nameOf(up.key as Node));
        if (kind === 'unknown') break;
        if (kind === 'text' && inTemplate && !indirect) return 'shown';
        return byName(kind);
      }
      case 'PropertyDefinition':
        if (up.key === node) return 'ignored';
        return byName(kindOfName(nameOf(up.key as Node)));
      case 'VariableDeclarator':
        return byName(kindOfName(nameOf(up.id as Node)));
      case 'AssignmentPattern':
      case 'AssignmentExpression':
        return byName(kindOfName(nameOf(up.left as Node)));
      case 'ReturnStatement': {
        while (up.parent && !isFunction(up)) up = up.parent;
        if (up.type === 'FunctionDeclaration') return byName(kindOfName(nameOf(up.id as Node)));
        break;
      }
      case 'ArrowFunctionExpression':
        if (up.body !== node) return rest;
        break;
      case 'VExpressionContainer': {
        if (up.parent?.type !== 'VAttribute') return indirect ? 'label' : 'shown';
        const { key, parent } = up.parent as unknown as AST.VDirective;
        const directive = key.name.name;
        if (directive === 'text' || directive === 'html') return indirect ? 'label' : 'shown';
        if (directive !== 'bind' || key.argument?.type !== 'VIdentifier') return 'label';
        const kind = kindOfAttribute(parent.parent, key.argument.rawName);
        if (kind === 'technical') return 'ignored';
        return kind === 'text' && !indirect ? 'shown' : 'label';
      }
      default:
        // Any other statement ends the search. The others pass the value on, such as "as" and "[]".
        if (/(Statement|Declaration|Program)$/.test(up.type)) return rest;
    }
  }
  return rest;
}

const isText: Record<Level, (text: string) => boolean> = {
  shown: (text) => hasLetter(text.replaceAll(hole, '')),
  label: (text) => isSentence(text) || isCapitalised(text),
  other: isSentence,
  ignored: () => false,
};

interface TemplateServices {
  defineTemplateBodyVisitor?: (
    template: Record<string, (node: never) => void>,
    script?: Rule.RuleListener,
  ) => Rule.RuleListener;
}

export const noTextInComponents: Rule.RuleModule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      text: 'Interface text "{{text}}" is written in the code. Move it to web/src/i18n/ (AC-44).',
    },
  },
  create(context) {
    const report = (node: Pick<AST.Node, 'loc'>, text: string): void => {
      const short = text.trim().replaceAll(hole, '…').replace(/\s+/g, ' ').slice(0, 40);
      context.report({ loc: node.loc, messageId: 'text', data: { text: short } });
    };
    const visitor = (inTemplate: boolean): Record<string, (node: never) => void> => {
      const check = (node: Node, text: string): void => {
        if (hasLetter(text) && isText[levelOf(node, inTemplate)](text)) report(node, text);
      };
      return {
        Literal(node: Node) {
          if (typeof node.value === 'string') check(node, node.value);
        },
        TemplateLiteral(node: Node) {
          const quasis = node.quasis as { value: { cooked?: string | null } }[];
          check(node, quasis.map(({ value }) => value.cooked ?? '').join(hole));
        },
      };
    };

    const script = visitor(false) as Rule.RuleListener;
    const services = context.sourceCode.parserServices as TemplateServices;
    // Only .vue files have a template.
    if (!services.defineTemplateBodyVisitor) return script;

    return services.defineTemplateBodyVisitor(
      {
        ...visitor(true),
        VText(node: AST.VText) {
          if (hasLetter(node.value)) report(node, node.value);
        },
        'VAttribute[directive=false]'(node: AST.VAttribute) {
          const text = node.value?.value ?? '';
          const element = node.parent.parent;
          const kind = kindOfAttribute(element, node.key.rawName);
          const ofComponent = /^[A-Z]|^component$|-/.test(element.rawName);
          const level: Level =
            kind === 'text'
              ? 'shown'
              : kind === 'technical'
                ? 'ignored'
                : ofComponent
                  ? 'label'
                  : 'other';
          if (isText[level](text)) report(node, text);
        },
      },
      script,
    );
  },
};
