# DisasterOps Historical Backtest Report

## Limitations
- Built from daily `weather_daily_history` only (`rain_24h = day`, `rain_72h = rolling 3 days`).
- Forecast terms use actual subsequent 1-day / 3-day rainfall (**perfect-forecast assumption**).
- Soil moisture is unavailable in the daily archive, so the flood soil-moisture multiplier is skipped.

## Event Hit / Miss Results

| Date | District(s) | Taluka(s) | Type | Outcome | Max Score | Max Level | Peak Taluka |
|---|---|---|---|---|---:|---|---|
| 2019-08-05..2019-08-09 | Kolhapur;Sangli | Karvir;Shirol;Miraj;Palus;Walwa | flood | NO_DATA | N/A | no_data | — |
| 2021-07-22..2021-07-25 | Kolhapur;Sangli | (All in district) | flood | NO_DATA | N/A | no_data | — |
| 2021-07-22..2021-07-23 | Satara | Patan;Mahabaleshwar;Wai | landslide | NO_DATA | N/A | no_data | — |
| 2020-10-13..2020-10-15 | Solapur | Pandharpur;Barshi;Mohol;Madha | flood | NO_DATA | N/A | no_data | — |
| 2019-09-25 | Pune | Pune City;Haveli | flood | NO_DATA | N/A | no_data | — |
| 2014-07-30 | Pune | Ambegaon | landslide | NO_DATA | N/A | no_data | — |

## Monsoon Flag Rate (June–September 2015–2024)

- Evaluated taluka-days: **0**
- **flood**: 0.0% (0 high/critical)
- **heavy_rain**: 0.0% (0 high/critical)
- **landslide**: 0.0% (0 high/critical)

**Summary: 0 / 0 evaluated events HIT (total listed: 6) | Monsoon Flag Rates (Jun-Sep 2015-2024, n=0 taluka-days): flood=0.0%, heavy_rain=0.0%, landslide=0.0%**
