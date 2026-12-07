/**
 * Checks if a given number is a power of two.
 *
 * @param n The number
 * @returns If the number is a power of two
 */
export function isPowerOfTwo(n: number): boolean {
	return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}
