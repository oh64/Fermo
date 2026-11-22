export async function copyText(text: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(text);
	} catch {
		const area = document.createElement("textarea");
		area.value = text;
		area.style.position = "fixed";
		area.style.top = "-1000px";
		area.style.opacity = "0";
		document.body.append(area);
		area.select();
		try {
			document.execCommand("copy");
		} catch {
			// nvm
		}
		area.remove();
	}
}
