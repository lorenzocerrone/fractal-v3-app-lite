// The URL of an OME-Zarr to open: a plate, a well or an image, on an HTTP server that
// answers range requests and allows this page's origin (CORS). The page keeps it as
// the folder that holds it (`source`) and its name (`node`), as the core's address does.
import { useEffect, useState } from 'react';
import { splitAddress } from '../lib/catalogue/plain.js';

/** The URL of the OME-Zarr of an address. */
export const joinAddress = (source, node) => (source && node ? `${source.replace(/\/+$/, '')}/${node}` : source);

export default function OpenBar({ source, node, onOpen, busy }) {
	const [url, setUrl] = useState(joinAddress(source, node));
	useEffect(() => setUrl(joinAddress(source, node)), [source, node]);

	const submit = (event) => {
		event.preventDefault();
		const { source, node } = splitAddress(url);
		onOpen(source, node);
	};

	return (
		<form className="card open" onSubmit={submit} aria-label="open an OME-Zarr">
			<label>
				<span>OME-Zarr URL</span>
				<input
					type="url"
					required
					value={url}
					onChange={(event) => setUrl(event.target.value)}
					placeholder="https://host/data/plate.zarr, or a well or an image in it"
					spellCheck={false}
					data-testid="address"
				/>
			</label>
			<button type="submit" disabled={busy}>
				Open
			</button>
		</form>
	);
}
