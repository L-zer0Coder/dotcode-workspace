# Cooperative writer lock

DotCode uses an advisory lock to keep two cooperating tasks from writing to the same Git repository at the same time. Git tools and other editors that do not use the lock can still change files.

A task can begin only from the expected clean checkpoint. Finish records a new clean commit and releases its lock. Do not remove a lock just because a tool or chat closed: first verify that the previous writer has actually stopped and recover the current Git state.

For a local reproduction, run the writer contention check as part of `npm.cmd run verify`. It creates only synthetic repositories and exercises concurrent claims, invalid release tokens, and reacquisition.
