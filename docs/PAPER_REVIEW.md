# Paper review and version 2

## Correct before you share the paper again

1. **Thirsty share in Scenario C.** The text says the robot spent 40% of the simulation in the Thirsty state. The pie in Fig. 4 shows about 25%, and rebuilding the run from the paper's own rates gives 25.3%. Change the 40%.
2. **Low battery "at Virtual Hour 12".** In Fig. 4 the battery crosses 20% at about hour 10.7. Hour 12 is when it reaches the charger, at about 13%.
3. **Models described but not run.** Equation 7 separates idle and driving loads, but the MATLAB script subtracts the same amount every step (`rate.battery`), which is why the battery lines are straight. The random factor in equation 6 isn't in the script either. Either add both or describe them as planned.
4. **Reference 4** (Hamdy, "Smart Irrigation Systems using IoT", *IEEE Internet of Things Journal*, 2019). A web search did not turn it up. Check it against IEEE Xplore, or replace it.
5. **"Real-world transpiration data".** The multipliers 0.5, 1.0 and 1.8 have no source. Cite one, or call them design values.
6. **Strength of the claim.** The abstract says the results confirm that mobility improves visibility "without creating user fatigue". No users took part, so the simulation can't show that. "Is designed to" would be accurate.
7. **Reference 5** is a six-legged robot manual. It has no clear link to a wheeled pot.

## What checked out

The decay model is right. From 70%, Snake plant ends at 45%; Golden pothos crosses 30% at hour 19.2; Peace lily crosses 50% at hour 5.3. `npm test` repeats these.

One thing to know: 50% a day is a demo speed. At that rate a Peace lily needs water about twice a day. The simulator has a drying-speed control, and the "Real-life drying speed" scenario uses 10% a day.

## Gaps filled in version 2

| Gap in the paper | Version 2 |
|---|---|
| Light is sensed but never used | Daily light total, and a Sun-seeking state |
| Thresholds have no hysteresis | Latches: charge to 97%, drink to well above the line |
| Sleeps where it stands | Sleeps on the dock |
| Reacts to thirst only at the threshold | Forecasts overnight soil and asks in the evening |
| Position assumed exact; noise listed as future work | Extended Kalman filter, wall tags, recovery when lost |
| No obstacles | A* route planning, distance sensor, waits for people |
| "Emotion Engine" has no equations | Valence and arousal from needs, scaled by species |
| Euler steps drift on curves | Midpoint integration |
| No fault handling | Lift, ledge and hang detection stop the wheels |

## Paper rules against version 2

`npm run experiments`: 7 days, working household, 3 rooms, 5 seeds.

| Plant | Brain | Thirsty, h/day | Light, % of need | Lowest battery | Driven, m/day |
|---|---|---|---|---|---|
| Snake plant | Paper | 0.00 | 88 | 20% | 153 |
| | v2 | 0.04 | 179 | 45% | 55 |
| Golden pothos | Paper | 0.00 | 62 | 20% | 157 |
| | v2 | 0.00 | 142 | 44% | 57 |
| Peace lily | Paper | 0.05 | 68 | 20% | 155 |
| | v2 | 0.34 | 155 | 39% | 64 |

Read it fairly:

- Version 2 waits longer for water. It asks a person first and uses the station after 30 minutes. Set "Gets water from" to the station to remove that wait.
- The paper doesn't say how often the robot wanders. The simulator assumes every 8 to 17 minutes, and the distance figures depend on it.
- Both brains share the new navigation. The paper's own straight-line driving would hit the furniture.
- Light needs are design defaults, so compare the brains with each other, not with a real plant's health.
