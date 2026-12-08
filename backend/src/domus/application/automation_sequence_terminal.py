"""Reconcile a settled run when a restore rolls back its durable cursor."""

from dataclasses import dataclass, replace
from typing import cast

from domus.application.automation_sequence_documents import read_sequence_run, sequence_run_document
from domus.application.commands import AtomicCommands, Change
from domus.application.fixed_materialization import MaintenanceScope
from domus.application.ports import Clock, Identifiers, Receipts, Transactions, UnitOfWork
from domus.domain.automation_sequence_progress import (
    AutomationSequenceRun,
    SequenceHalt,
    SequenceProgress,
    SequenceStatus,
)
from domus.domain.errors import Forbidden, StorageFailure
from domus.domain.storage import CommandKey, JsonDocument, Receipt

_TERMINAL = "automation.sequence.settle"


def _key(run: AutomationSequenceRun) -> CommandKey:
    return CommandKey(run.binding.household_id, run.binding.principal, _TERMINAL, run.run_id)


def _payload(run: AutomationSequenceRun) -> JsonDocument:
    return JsonDocument.from_value(
        {
            "run_id": run.run_id,
            "grant_id": run.binding.grant_id,
            "plan": run.progress.plan.document().encoded,
        }
    )


def _original(proof: Receipt, run: AutomationSequenceRun) -> AutomationSequenceRun:
    actual = read_sequence_run(cast(str, proof.result.decode().get("settled")))
    if (
        proof.payload_fingerprint != _payload(run).fingerprint
        or actual.progress.status.pending
        or actual.progress.status is SequenceStatus.FAILED
        or actual.progress.plan != run.progress.plan
        or actual.results[: len(run.results)] != run.results
        or replace(actual, progress=run.progress, results=run.results, revision=run.revision) != run
    ):
        raise StorageFailure("invalid_automation_sequence_terminal_proof")
    return actual


def original_terminal(
    receipts: Receipts, run: AutomationSequenceRun
) -> AutomationSequenceRun | None:
    proof = receipts.get(_key(run))
    return None if proof is None else _original(proof, run)


@dataclass(frozen=True, slots=True)
class _TerminalAuthority:
    scope: MaintenanceScope
    previous: AutomationSequenceRun

    def require(self, command: CommandKey, unit: UnitOfWork) -> None:
        home = self.scope.require(unit).household_id
        if (
            command != _key(self.previous)
            or home != self.previous.binding.household_id
            or self.scope.installation != self.previous.binding.installation
            or not self.previous.progress.status.pending
            or unit.automation_sequences.run(home, self.previous.run_id) != self.previous
        ):
            raise Forbidden("automation_sequence_terminal_denied")


@dataclass(frozen=True, slots=True)
class SequenceTerminals:
    transactions: Transactions
    scope: MaintenanceScope
    clock: Clock
    identifiers: Identifiers

    def persist(
        self, unit: UnitOfWork, previous: AutomationSequenceRun, changed: AutomationSequenceRun
    ) -> AutomationSequenceRun:
        def apply(_unit: UnitOfWork) -> Change:
            fact = JsonDocument.from_value({"settled": sequence_run_document(changed).encoded})
            return Change(fact, fact, fact, requires_delivery=False)

        proof = AtomicCommands(
            self.transactions,
            _TerminalAuthority(self.scope, previous),
            self.clock,
            self.identifiers,
        ).in_unit(unit, _key(previous), _payload(previous), apply)
        actual = _original(proof, previous)
        recorded = replace(actual, revision=previous.revision + 1)
        unit.automation_sequences.save(previous, recorded)
        return recorded

    def cancel(self, unit: UnitOfWork, run: AutomationSequenceRun) -> AutomationSequenceRun:
        return self.persist(unit, run, run.advance(run.progress.halt(SequenceHalt.CANCELLED)))

    def cancel_pending(self, unit: UnitOfWork, rule_id: str) -> None:
        home = self.scope.require(unit).household_id
        pending = unit.automation_sequences.pending(home, rule_id)
        if len(pending) > 100:
            raise StorageFailure("invalid_automation_sequence_queue")
        for run in pending:
            self.cancel(unit, run)


def terminal_run_at_current_revision(
    unit: UnitOfWork, run: AutomationSequenceRun
) -> AutomationSequenceRun:
    if not run.progress.status.pending:
        return run
    actual = original_terminal(unit.receipts, run)
    return run if actual is None else replace(actual, revision=run.revision)


def initial_run(run: AutomationSequenceRun) -> AutomationSequenceRun:
    if run.approval is not None and run.approval.reopened:
        return run
    return replace(run, progress=SequenceProgress(run.progress.plan), results=(), revision=1)
