function getTimeRange(now = new Date()) {
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    const day = now.getUTCDate();
    const hour = now.getUTCHours();

    const offsetDays = hour >= 23 ? 1 : 0;

    const predictionDate = new Date(Date.UTC(year, month, day + offsetDays, 0, 0, 0, 0));
    const end = new Date(Date.UTC(year, month, day + offsetDays - 1, 0, 0, 0, 0));
    const start = new Date(Date.UTC(year, month, day + offsetDays - 4, 0, 0, 0, 0));

    return {
        start,
        end,
        predictionDate
    };
}

const KUNNA_URL =
    process.env.KUNNA_URL ||
    "https://api.kunna.io/openapi/measurements/query/data";

async function fetchKunna(timeStart, timeEnd) {
    const token = process.env.TOKEN || process.env.KUNNA_TOKEN;
    const alias = process.env.KUNNA_ALIAS || "6339566";

    const response = await fetch(KUNNA_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-token-open-api": token
        },
        body: JSON.stringify({
            time_range: {
                start: timeStart.toISOString(),
                end: timeEnd.toISOString()
            },
            filters: [
                { field: "magnitude", values: ["electricityfacility"] },
                { field: "device_id", values: [alias] }
            ],
            options: {
                limit: 4000
            }
        })
    });

    if (!response.ok) {
        const errText = await response.text();
        throw new Error(`KUNNA_BAD_STATUS:${response.status} -> ${errText}`);
    }

    const json = await response.json();
    const records = json?.data?.records;

    if (!Array.isArray(records)) {
        throw new Error("KUNNA_INVALID_RESULT");
    }

    return records;
}

function processMeasurements(records) {
    const measurements = records
        .map((r) => {
            const fecha = new Date(r.timestamp);
            return {
                date: fecha.toISOString().slice(0, 10),
                timestamp: fecha,
                consumption: Number(r.value)
            };
        })
        .filter(
            (m) =>
                !Number.isNaN(m.timestamp.getTime()) &&
                Number.isFinite(m.consumption)
        )
        .sort((a, b) => b.timestamp - a.timestamp);

    if (measurements.length < 3) {
        const error = new Error("Not enough measurements from KUNNA");
        error.status = 422;
        throw error;
    }

    return measurements;
}

function buildFeatures(measurements, predictionDate) {
    const consumo_t = measurements[0].consumption;
    const consumo_t_1 = measurements[1].consumption;
    const consumo_t_2 = measurements[2].consumption;

    const hora = predictionDate.getUTCHours();
    const dia_semana = predictionDate.getUTCDay();
    const mes = predictionDate.getUTCMonth() + 1;
    const dia_mes = predictionDate.getUTCDate();

    return [
        consumo_t,
        consumo_t_1,
        consumo_t_2,
        hora,
        dia_semana,
        mes,
        dia_mes
    ];
}

async function getFeatures() {
    const timeRange = getTimeRange();
    const records = await fetchKunna(timeRange.start, timeRange.end);
    const measurements = processMeasurements(records);
    const features = buildFeatures(measurements, timeRange.predictionDate);

    return {
        source: "KUNNA",
        deviceId: process.env.KUNNA_ALIAS || "6339566",
        magnitude: "electricityfacility",
        metric: "kWh",
        timeStart: timeRange.start,
        timeEnd: timeRange.end,
        predictionDate: timeRange.predictionDate,
        measurements: measurements.slice(0, 3).map((m) => ({
            timestamp: m.timestamp,
            consumption: m.consumption
        })),
        features,
        featureCount: features.length
    };
}

module.exports = {
    getFeatures
};