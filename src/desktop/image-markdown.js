import { fromMarkdown } from 'mdast-util-from-markdown';

// Source offsets let us change images without reserializing the document.
export function imageReferences(text) {
  const tree = fromMarkdown(text);
  const definitions = new Map();
  const visit = (node, callback) => { callback(node); node.children?.forEach((child) => visit(child, callback)); };
  visit(tree, (node) => { if (node.type === 'definition' && !definitions.has(node.identifier)) definitions.set(node.identifier, node); });
  const images = [];
  visit(tree, (node) => {
    const target = node.type === 'image' ? node : node.type === 'imageReference' ? definitions.get(node.identifier) : null;
    if (target) images.push({ start: node.position.start.offset, end: node.position.end.offset, src: target.url, alt: node.alt || '', title: target.title || '' });
  });
  return images;
}

export function rewriteImages(text, replacements) {
  const map = new Map(replacements.map(({ src, local }) => [src, local]));
  for (const ref of imageReferences(text).reverse()) {
    const local = map.get(ref.src);
    if (!local || local === ref.src) continue;
    const alt = ref.alt.replace(/[\\[\]]/g, '\\$&');
    const title = ref.title ? ` "${ref.title.replace(/[\\"]/g, '\\$&')}"` : '';
    text = text.slice(0, ref.start) + `![${alt}](<${local}>${title})` + text.slice(ref.end);
  }
  return text;
}
