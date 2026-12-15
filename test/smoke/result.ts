/** What the smoke Worker reports back to the test that runs it. */
export interface SmokeResult {
	process: string;
	github: {
		name: string;
		stars: number;
		jwtIssuer: string | null;
		jwtValid: boolean;
		repoAuth: string | null;
	};
	tangled: { name: string; stars: number; forks: number };
}
