# Home Assistant household attention qualification

The [owning specification](../../specs/home-assistant-attention.md) defines
five cases for the [read-only household alert](../tasks/ha-attention.md).

| Case | Verification |
| --- | --- |
| `ha-attention-C01` | The [technical and protected summary tests](../../tests/backend/test_ha_attention_installation.py) check the exact timed deadline, overdue behavior and eligibility. The [date-only parity tests](../../tests/backend/test_task_overview.py) use the saved zone and a reviewed recurring date. |
| `ha-attention-C02` | The same installation tests compare exact minimum, availability reduced by a reservation, replenishment and the ordered transitions between both reasons and either reason. Reads preserve the household records. |
| `ha-attention-C03` | The installation tests verify the disabled route, wrong source, read-only methods, bounded input, rotation and grant isolation. The [Core fixture](../../tests/ha/calendar_smoke.py) checks that the unattended confirmation defaults off, rejects false and prevents a probe until confirmed. |
| `ha-attention-C04` | The Core fixture covers English and Spanish, unavailable without stale attributes, rejected responses, recovery, same-source rotation, wrong-source rejection and identity after a fresh Core process. |
| `ha-attention-C05` | The [pinned image test](../../tests/containers/test_ha_attention_image.py) checks each condition, empty success, failure and same-source credential rotation through real Core and the exact Ingress and standalone images on both architectures. The [core image test](../../tests/containers/test_app_image.py) also checks channel and installation isolation. Record the candidate observations on the linked implementation PR. |

See [Domus #205](https://github.com/vypdev/domus/issues/205) for the approved
Home Assistant audience and the publication record.
