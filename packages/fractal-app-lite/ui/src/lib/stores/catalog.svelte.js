// The datasets and the task packages that the server knows.
export const catalog = $state({ datasets: [], packages: [] });

export function taskOf(ref, kind = 'tasks') {
	if (!ref) return null;
	const manifest = catalog.packages.find(
		(one) => one.package === ref.package && one.version === ref.version
	);
	return (manifest?.[kind] || []).find((task) => task.name === ref.name) ?? null;
}

export function allTasks(kind = 'tasks') {
	return catalog.packages.flatMap((manifest) =>
		(manifest[kind] || []).map((task) => ({
			ref: { package: manifest.package, name: task.name, version: manifest.version },
			task
		}))
	);
}
