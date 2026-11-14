# Duty Chain

## Read schedule behaviour

- The schedule reader accepts both 4-letter ICAO airport codes and 3-letter IATA airport codes.
- When both airport codes on a read leg are 3-letter IATA codes, the displayed off-block and on-block times are treated as local airport times by default and converted to UTC for the Duty Chain calculations.
- A leg read with 3-letter airport codes defaults to **Positioning** when the source does not explicitly provide another supported leg type.
- If the schedule explicitly identifies its times as UTC or Z, that explicit time basis takes precedence.
- Airport and time-zone information comes from the website airport data already used by Duty Chain.

## WOCL

The WOCL acclimatisation control follows the WOCL regulation supplied for this project. The information icon beside **Acclimatized** displays that supplied wording in the interface.
