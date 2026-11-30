const normalizeApiUrl = (value: string) => value.replace(/\/+$/, "");

const isLoopbackHost = (hostname: string) =>
	hostname === "localhost" ||
	hostname === "127.0.0.1" ||
	hostname === "::1" ||
	hostname.endsWith(".localhost");

export const normalizeSafeApiUrl = (value: string) => {
	const url = new URL(value);
	const isHttps = url.protocol === "https:";
	const isLocalHttp = url.protocol === "http:" && isLoopbackHost(url.hostname);
	if (!isHttps && !isLocalHttp) {
		throw new Error(
			"ARTICLESH_API_URL and --api-url must use HTTPS, except for localhost development URLs.",
		);
	}

	return normalizeApiUrl(url.toString());
};
