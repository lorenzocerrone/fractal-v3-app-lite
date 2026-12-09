<script>
	import { page as route } from '$app/state';
</script>

<div class="sheet">
	<section class="card">
		<h2>{route.status === 404 ? 'The application has no such page' : 'The page failed'}</h2>
		<p class="muted">{route.error?.message}</p>
		<a href="/projects">Go to the projects</a>
	</section>
</div>
