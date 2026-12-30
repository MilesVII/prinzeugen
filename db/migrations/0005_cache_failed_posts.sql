-- The cache worker also picks up posts that failed to publish, so its queue index covers them.

drop index if exists pool_cache_queue_idx;
create index pool_cache_queue_idx on pool (id) where (approved is null or failed) and cache_file is null;
