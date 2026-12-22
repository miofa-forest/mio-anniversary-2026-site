import { BentoCache, bentostore } from 'bentocache'
import { memoryDriver } from 'bentocache/drivers/memory'
import { redisDriver, redisBusDriver } from 'bentocache/drivers/redis'
import { getClient } from './redis';

/**
 * Creates a cache instance.
 *
 * @returns The created instance
 */
function createCache() {
    const redis = getClient();
    return new BentoCache({
        prefix: 'bento',
        default: 'multitier',
        stores: {
            multitier: bentostore()
                .useL1Layer(
                    memoryDriver({
                        maxSize: '10mb'
                    })
                )
                .useL2Layer(
                    redisDriver({
                        connection: redis
                    })
                )
                .useBus(
                    redisBusDriver({
                        connection: redis,
                        retryQueue: {
                            enabled: true,
                            maxSize: 100
                        }
                    })
                )
        }
    });
}

type Cache = ReturnType<typeof createCache>;
type CacheNamespace = ReturnType<Cache['namespace']>;

/** The active cache */
let cache: Cache | null = null;

/**
 * Retrieves a cache, initializing if needed.
 *
 * @param namespace The cache namespace to use
 * @returns A client to the cache under that namespace
 */
export function getCache(namespace: string): CacheNamespace {
    if (!cache) {
        // Initialize the store
        cache = createCache();
    }

    return cache.namespace(`{${namespace}}`);
}
