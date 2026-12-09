// What the opened node holds: the plates with their layout, the images, the labels.
export default function Summary({ catalogue }) {
	const { dataset, plates, wells, images, tables, node } = catalogue;
	const labels = [...new Set(images.flatMap((image) => image.labels))];
	const level = (name) => tables.filter((table) => table.level === name);
	const imageTableNames = new Set(level('image').map((table) => table.name));
	const facts = [
		['OME-Zarr', '0.5'],
		['Plates', plates.length],
		['Wells', wells.length],
		['Images', images.length],
		['Labels', labels.length ? labels.join(', ') : 'none'],
		['Plate tables', level('plate').length],
		['Well tables', level('well').length],
		['Image tables', level('image').length ? `${level('image').length} tables, ${imageTableNames.size} ${imageTableNames.size === 1 ? 'name' : 'names'}` : 0]
	];
	return (
		<section className="card" data-testid="summary">
			<h2>{dataset ? `Dataset ${dataset.name}` : `Node ${node}`}</h2>
			<dl className="facts">
				{facts.map(([name, value]) => (
					<div key={name} data-testid={`fact-${name.toLowerCase().replace(' ', '-')}`}>
						<dt>{name}</dt>
						<dd>{value}</dd>
					</div>
				))}
			</dl>
			{plates.length > 0 && (
				<ul className="plates" data-testid="plates">
					{plates.map((plate) => (
						<li key={plate.path} data-testid="plate">
							<code>{plate.path}</code> {plate.plate && <span className="muted">({plate.plate})</span>} ·{' '}
							{plate.rows.length} × {plate.columns.length} layout · {plate.wells.length} wells ·{' '}
							{images.filter((image) => image.path.startsWith(`${plate.path}/`)).length} images
						</li>
					))}
				</ul>
			)}
			<p className="muted small">Read from the metadata only: {catalogue.reads} JSON documents, no table data.</p>
		</section>
	);
}
