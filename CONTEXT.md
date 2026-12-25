# Nimbus

A personal, always-on team of AI bots that chat, code and run missions on the user's own server.

## Language

**Check**:
A command run against a specific set of files that either passes or fails. Its result is evidence for those files only.
_Avoid_: Test run, verification command

**Probe**:
An instant look at whether a mission left something in place, such as a file that exists or an address that responds. It is not a Check.
_Avoid_: File check, health check

**Interrupted**:
The outcome of a Check that never finished because Nimbus stopped. It is neither a pass nor a fail and proves nothing.
_Avoid_: Failed, stale
