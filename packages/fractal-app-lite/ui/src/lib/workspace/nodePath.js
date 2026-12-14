// The place of a node on the disk: the folder of its dataset, then its path. The
// folder is absolute, and is the one of the machine of the runner.

/** The separator of a folder: the one that it holds, a slash by default. */
const separatorOf = (folder) => (folder.includes('\\') && !folder.includes('/') ? '\\' : '/');

/**
 * The folder of the dataset as the start of the path of a node, with its separator
 * at the end, or an empty text when the page does not know the folder.
 */
export function rootOf(folder) {
	if (!folder) return '';
	const separator = separatorOf(folder);
	return folder.endsWith(separator) ? folder : `${folder}${separator}`;
}

/** The absolute path of a node, or its path alone when the folder is not known. */
export function absolutePath(folder, path) {
	const root = rootOf(folder);
	if (!root) return path;
	return `${root}${separatorOf(folder) === '/' ? path : path.replaceAll('/', '\\')}`;
}
