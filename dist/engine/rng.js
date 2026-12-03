/**
 * Deterministic Seeded PRNG (Mulberry32) for 100% reproducible simulations,
 * counterfactual comparisons, and multi-seed benchmark runs.
 */
export class SeededRng {
    state;
    constructor(seed) {
        this.state = seed >>> 0;
        if (this.state === 0) {
            this.state = 0x6d2b79f5;
        }
    }
    /** Returns uniform float in [0, 1) */
    next() {
        let t = (this.state += 0x6d2b79f5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    /** Returns integer in [min, max] inclusive */
    int(min, max) {
        return Math.floor(this.next() * (max - min + 1)) + min;
    }
    /** Returns float in [min, max) */
    range(min, max) {
        return min + this.next() * (max - min);
    }
    /** Standard normal sample via Box-Muller transform */
    normal(mean = 0, std = 1) {
        const u1 = Math.max(1e-9, this.next());
        const u2 = this.next();
        const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
        return mean + z * std;
    }
    /** Poisson draw via Knuth algorithm (exact for lambda <= 30) or Gaussian approx */
    poisson(lambda) {
        if (lambda <= 0)
            return 0;
        if (lambda > 30) {
            return Math.max(0, Math.round(this.normal(lambda, Math.sqrt(lambda))));
        }
        const L = Math.exp(-lambda);
        let k = 0;
        let p = 1;
        do {
            k += 1;
            p *= this.next();
        } while (p > L);
        return k - 1;
    }
    /** Pick an item according to non-negative weights */
    weightedPick(items, weights) {
        const total = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
        if (total <= 0)
            return items[0];
        let r = this.next() * total;
        for (let i = 0; i < items.length; i++) {
            r -= Math.max(0, weights[i]);
            if (r <= 0)
                return items[i];
        }
        return items[items.length - 1];
    }
}
