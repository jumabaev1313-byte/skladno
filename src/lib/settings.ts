export type ForecastSettings = {
  forecastDays: number;
  lowDays: number;
  staleDays: number;
};

// Один текст правила для подсказки в форме и для ошибки валидации на сервере.
export const FORECAST_RULE_TEXT = "Дни низкого остатка < дней прогноза < дней залежалости";

export function normalizeForecastSettings(input: {
  forecastDays: unknown;
  lowDays: unknown;
  staleDays: unknown;
}): ForecastSettings {
  const forecastDays = Number(input.forecastDays);
  const lowDays = Number(input.lowDays);
  const staleDays = Number(input.staleDays);
  return { forecastDays, lowDays, staleDays };
}

export function validateForecastSettings(input: ForecastSettings): ForecastSettings {
  const { forecastDays, lowDays, staleDays } = input;
  if (!Number.isInteger(forecastDays) || !Number.isInteger(lowDays) || !Number.isInteger(staleDays)) {
    throw new Error("Пороговые значения должны быть целыми числами");
  }
  if (forecastDays <= 0 || lowDays <= 0 || staleDays <= 0) {
    throw new Error("Пороговые значения должны быть больше нуля");
  }
  if (!(lowDays < forecastDays && forecastDays < staleDays)) {
    throw new Error(`Должно выполняться: ${FORECAST_RULE_TEXT.toLowerCase()}`);
  }
  return input;
}

export function parseForecastSettings(form: {
  forecastDays: unknown;
  lowDays: unknown;
  staleDays: unknown;
}): ForecastSettings {
  return validateForecastSettings(normalizeForecastSettings(form));
}
