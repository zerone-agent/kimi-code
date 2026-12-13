import { getMarkdown, parseMarkdownToStructure, type ParsedNode } from 'markstream-vue';
import { configureMarkdownIt } from './inlineMath';

export function parseMarkdownDocument(source: string): ParsedNode[] {
  const parser = configureMarkdownIt(getMarkdown('document-export'));
  return parseMarkdownToStructure(source, parser, { final: true });
}
