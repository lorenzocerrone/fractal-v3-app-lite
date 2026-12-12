<script>
	import { page as route } from '$app/state';
	import { ERROR_PAGE } from '$lib/words.js';
</script>

<div class="sheet">
	<section class="card">
		<h2>{route.status === 404 ? ERROR_PAGE.notFound : ERROR_PAGE.failed}</h2>
		<p class="muted">{route.error?.message}</p>
		<a href="/projects">{ERROR_PAGE.toProjects}</a>
	</section>
</div>
