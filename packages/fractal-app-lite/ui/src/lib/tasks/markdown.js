// The text of a task package as blocks to draw: a small and safe part of Markdown.
// The page draws the blocks as elements of its own, and never as HTML of the text.
// A manifest is the text of someone else. Pure functions, with tests for `node --test`.

const INLINE = /(``[^`]+``|`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;

/**
 * The parts of one line: { kind, text }, with `href` for a link. The kinds are
 * 'text', 'code' (one or two backticks: a docstring of Python uses two), 'b', 'i'
 * and 'a'. A link is a link only with an address of the web.
 */
export function spans(text) {
	const found = [];
	let last = 0;
	for (const match of text.matchAll(INLINE)) {
		if (match.index > last) found.push({ kind: 'text', text: text.slice(last, match.index) });
		const part = match[0];
		if (part.startsWith('``')) found.push({ kind: 'code', text: part.slice(2, -2) });
		else if (part.startsWith('`')) found.push({ kind: 'code', text: part.slice(1, -1) });
		else if (part.startsWith('**')) found.push({ kind: 'b', text: part.slice(2, -2) });
		else if (part.startsWith('*')) found.push({ kind: 'i', text: part.slice(1, -1) });
		else {
			const at = part.indexOf('](');
			found.push({ kind: 'a', text: part.slice(1, at), href: part.slice(at + 2, -1) });
		}
		last = match.index + part.length;
	}
	if (last < text.length) found.push({ kind: 'text', text: text.slice(last) });
	return found;
}

/**
 * The blocks of a text: a paragraph ('p'), a heading ('h', with `level`), an item of
 * a list ('li') and a block of code ('code', with `text`). The lines of a paragraph
 * are one line: a docstring breaks its lines where its source does.
 */
export function blocks(text) {
	const found = [];
	let lines = []; // the lines of the paragraph that is open
	let code = null; // the lines of the block of code that is open
	const close = () => {
		if (lines.length) found.push({ kind: 'p', text: lines.join(' ') });
		lines = [];
	};
	for (const raw of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
		const line = raw.trim();
		if (code) {
			if (line.startsWith('```')) {
				found.push({ kind: 'code', text: code.join('\n') });
				code = null;
			} else code.push(raw);
			continue;
		}
		if (line.startsWith('```')) {
			close();
			code = [];
			continue;
		}
		if (line === '') {
			close();
			continue;
		}
		const heading = /^(#{1,6})\s+(.*)$/.exec(line);
		if (heading) {
			close();
			found.push({ kind: 'h', level: heading[1].length, text: heading[2] });
			continue;
		}
		const item = /^(?:[-*]|\d+[.)])\s+(.*)$/.exec(line);
		if (item) {
			close();
			found.push({ kind: 'li', text: item[1] });
			continue;
		}
		// A line with a margin, after an item of a list, goes on with the item.
		const before = found.at(-1);
		if (!lines.length && before?.kind === 'li' && /^\s/.test(raw)) before.text += ` ${line}`;
		else lines.push(line);
	}
	if (code) found.push({ kind: 'code', text: code.join('\n') });
	close();
	return found.map((block) => (block.kind === 'code' ? block : { ...block, spans: spans(block.text) }));
}
