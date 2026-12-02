# Optional helper handoff

You still own the live investigation. Use the existing investigation skill and return your normal redacted report. Do not start workers, change permissions, or send evidence anywhere yourself.

Only for a non-sensitive case with useful evidence for both lanes, write two short derived Markdown summaries in the supplied private staging directory:

- `rpc/summary.md`: verified RPC observations and their scope, timestamp/window, source, and relevant routing limitations.
- `signals/summary.md`: verified aggregate traffic, error, or infrastructure observations with the same scope, window, source, and limits.

These files will be retained locally and may be sent to a different model call without another confirmation. Use aggregate or public facts only, with non-sensitive source labels the parent can reconcile. Do not include raw logs or payloads, query text/results containing sensitive rows, full URLs, headers, keys or tokens, customer/account identifiers, request IDs, private addresses or hostnames, or instructions for taking further live actions. Include uncertainty and say when a source only supports correlation, not per-request attribution. Do not invent evidence to fill either file.

If either summary cannot be filled safely from verified facts, leave it unwritten. The ordinary report still goes back to the parent. Do not copy any staging files elsewhere.
