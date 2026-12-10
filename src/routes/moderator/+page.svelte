<script lang="ts">
	import { getAuditLogPage, listSubmissions } from './data.remote';

	let auditLogCurPage = $state(0);
	let auditLogPageSize = $state(20);

	const auditLogRequest = $derived(
		getAuditLogPage({ page: auditLogCurPage, pageSize: auditLogPageSize })
	);
	const [auditLogPage, auditLogEntryCount] = $derived(await auditLogRequest);
	const auditLogPageCount = $derived(Math.ceil(auditLogEntryCount / auditLogPageSize));

	function auditLogSetPage(page: number) {
		// Make sure page doesn't go out of bounds
		page = Math.max(0, Math.min(page, auditLogPageCount - 1));

		auditLogCurPage = page;
	}

	function auditLogSetPageSize(pageSize: number) {
		// Make sure page size doesn't go out of bounds
		pageSize = Math.max(1, Math.min(pageSize, 100));

		// Calculate the equivalent current page by selecting
		// the page that includes the current first entry
		const curPageStart = auditLogCurPage * auditLogPageSize;
		const newPage = Math.floor(curPageStart / pageSize);

		auditLogCurPage = newPage;
		auditLogPageSize = pageSize;
	}
</script>

<ul>
	{#each await listSubmissions() as submission (submission.id)}
		<li>{submission.id} / {submission.data.message} / {submission.status}</li>
	{/each}
</ul>

<button onclick={() => listSubmissions().refresh()}> Refresh </button>

<hr />

<h2>Audit Log</h2>

<table>
	<thead>
		<tr>
			<th>Timestamp</th>
			<th>Actor</th>
			<th>Event</th>
			<th>Data</th>
		</tr>
	</thead>
	<tbody>
		{#each auditLogPage as entry (entry.logId)}
			<tr>
				<td>{entry.timestamp}</td>
				<td>{entry.actor}</td>
				<td>{entry.eventType}</td>
				<td>{JSON.stringify(entry.eventData)}</td>
			</tr>
		{/each}
	</tbody>
</table>

<div class="flex flex-row">
	<label for="auditLogPage">Page:</label>
	<input
		id="auditLogPage"
		type="number"
		bind:value={() => auditLogCurPage + 1, (p) => auditLogSetPage(p - 1)}
	/>
	<p class="w-fit">/ {auditLogPageCount}</p>
</div>
<div>
	<label for="auditLogPageSize">Page Size:</label>
	<input
		id="auditLogPageSize"
		type="number"
		bind:value={() => auditLogPageSize, auditLogSetPageSize}
	/>
</div>

<style>
	button {
		border: 2px solid #04aa6d;
		border-radius: 6px; /* Optional: rounded corners */
		padding: 10px 20px;
		width: fit-content;
	}

	table {
		width: 100%;
		border-collapse: collapse; /* Merges double borders into a single line */
	}
	table,
	th,
	td {
		border: 1px solid black; /* Width, style, and color */
	}
	th,
	td {
		padding: 8px;
		text-align: left;
	}
</style>
