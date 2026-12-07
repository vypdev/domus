"""Both automation formats use the same bounded admission budget."""

from domus.application.ports import UnitOfWork

MAX_PENDING_RULE = 100
MAX_PENDING_HOME = 1000


def automation_queue_full(unit: UnitOfWork, home: str, rule_id: str) -> bool:
    for rule, cap in ((rule_id, MAX_PENDING_RULE), (None, MAX_PENDING_HOME)):
        count = unit.automation_sequences.pending_count(home, rule_id=rule, limit=cap)
        remaining = cap - count
        if (
            remaining <= 0
            or unit.scheduled_automations.pending_count(home, rule_id=rule, limit=remaining)
            >= remaining
        ):
            return True
    return False
