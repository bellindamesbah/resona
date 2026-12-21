"""Domain errors surfaced to the HTTP layer."""


class AiRoutingDisabledError(Exception):
    """Raised when Settings has disabled all LLM / embedding backends."""

    MESSAGE = (
        "AI backends are disabled. Turn on routing in Settings, choose a backend, "
        "and save your changes."
    )

    def __init__(self) -> None:
        super().__init__(self.MESSAGE)
