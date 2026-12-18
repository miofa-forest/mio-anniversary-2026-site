<script lang="ts">
	import { getAuditLogPage } from './data.remote';

	let auditLogCurPage = $state(0);
	let auditLogPageSize = $state(20);

	const auditLogRequest = $derived(
		getAuditLogPage({ page: auditLogCurPage, pageSize: auditLogPageSize })
	);
	const [auditLogPage, auditLogEntryCount] = $derived(await auditLogRequest);
	const auditLogPageCount = $derived(Math.ceil(auditLogEntryCount / auditLogPageSize));

	/**
	 * Refresh all data.
	 */
	export function refresh(): void {
		auditLogRequest.refresh();
	}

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

<div class="flex h-auto max-h-full w-full flex-col gap-3 overflow-auto">
	<h2 class="text-4xl">Audit Log</h2>

	<div class="h-fit max-h-full min-h-[3lh] w-full overflow-auto">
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
	</div>

	<div class="flex w-full flex-col gap-6 sm:flex-row">
		<button
			onclick={() => auditLogRequest.refresh()}
			disabled={auditLogRequest.loading}
			class="w-fit">Refresh</button
		>
		<div class="flex flex-row flex-nowrap items-center gap-2">
			<label for="auditLogPage" class="whitespace-nowrap">Page:</label>
			<input
				id="auditLogPage"
				type="number"
				bind:value={() => auditLogCurPage + 1, (p) => auditLogSetPage(p - 1)}
				class="box-content w-[7ch] bg-[#141420]"
			/>
			<p class="w-fit whitespace-nowrap">/ {auditLogPageCount}</p>
		</div>
		<div class="flex flex-row flex-nowrap items-center gap-2">
			<label for="auditLogPageSize" class="whitespace-nowrap">Page Size:</label>
			<input
				id="auditLogPageSize"
				type="number"
				bind:value={() => auditLogPageSize, auditLogSetPageSize}
				class="box-content w-[7ch] bg-[#141420]"
			/>
		</div>
	</div>
</div>

<style>
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.88rem;
		text-align: left;
		background: #141420;
	}
	th {
		background: #1c1c2b;
		padding: 12px 16px;
		color: #cbd5e1;
		font-weight: 700;
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		border-bottom: 1px solid rgba(255, 255, 255, 0.1);
	}
	td {
		padding: 14px 16px;
		border-bottom: 1px solid rgba(255, 255, 255, 0.05);
		vertical-align: middle;
		color: #cbd5e1;
	}
	tr:hover td {
		background: rgba(255, 255, 255, 0.02);
	}

	button {
		padding: 8px 16px;
		background: #232334;
		border: 1px solid rgba(255, 255, 255, 0.12);
		border-radius: 6px;
		color: #fff;
		font-size: 0.85rem;
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
		transition: background 0.2s;
	}
	button:hover {
		background: #34344c;
	}
</style>
