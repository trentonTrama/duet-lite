// A remark plugin: `#12` in text becomes a link to TODO 12, as it does in today's app. Only plain
// text: not inside a link, which already goes somewhere, nor in code, which is a different node.

// The few Markdown-tree shapes this needs, rather than a dependency for their types.
type Text = { type: 'text'; value: string };
type Link = { type: 'link'; url: string; children: Text[] };
type Parent = { type: string; children?: Node[] };
type Node = Text | Link | Parent;

// After the start, a space or an opening bracket, so `a#1` or `issue#1` isn't taken for one.
const reference = /(^|[\s(])#(\d+)\b/g;

function split(text: Text): Node[] {
  const out: Node[] = [];
  let last = 0;
  for (const match of text.value.matchAll(reference)) {
    const [whole, before = '', id = ''] = match;
    const at = match.index + before.length;
    if (at > last) out.push({ type: 'text', value: text.value.slice(last, at) });
    out.push({ type: 'link', url: `#/t/${id}`, children: [{ type: 'text', value: `#${id}` }] });
    last = match.index + whole.length;
  }
  if (last === 0) return [text];
  if (last < text.value.length) out.push({ type: 'text', value: text.value.slice(last) });
  return out;
}

function walk(node: Node) {
  if (node.type === 'link' || node.type === 'linkReference') return;
  const parent = node as Parent;
  if (!parent.children) return;
  parent.children = parent.children.flatMap((child) => {
    if (child.type === 'text') return split(child as Text);
    walk(child);
    return [child];
  });
}

export function todoReferences() {
  return (tree: Node) => {
    walk(tree);
  };
}
