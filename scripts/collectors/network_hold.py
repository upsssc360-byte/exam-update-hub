"""Non-configurable collection hold pending independently verified controlled egress.

This is deliberately not a network filter. It provides no DNS or IP safety
claim; callers must not add an environment-variable bypass.
"""


class SourceCollectionHeld(RuntimeError):
    """Collection cannot run until egress and source rights are verified."""


def require_source_collection_ready() -> None:
    """Always fail closed; removal requires reviewed implementation, not config."""
    raise SourceCollectionHeld('SOURCE_COLLECTION_HARD_HOLD')
