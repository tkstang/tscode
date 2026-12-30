/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { useClientSettings } from "~/hooks/useSettings";
import { formatTimeOfDay } from "~/timestampFormat";
import { Input } from "../../ui/input";
import { Switch } from "../../ui/switch";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../../ui/select";
import { ToggleGroup, Toggle } from "../../ui/toggle-group";
import { weekdayShortLabel } from "../../settings/scheduledTasksSettings.logic";
import { startsLabel, type AutomationDraft } from "./automationDraft.logic";

function Hour({
  label,
  disabled,
  value,
  onChange,
}: {
  label: string;
  disabled: boolean;
  value: number;
  onChange: (value: number) => void;
}) {
  const format = useClientSettings((settings) => settings.timestampFormat);
  const title = (hour: number) => formatTimeOfDay(`${hour}:00`, format);
  return (
    <Select
      disabled={disabled}
      value={value}
      onValueChange={(hour) => {
        if (hour !== null) onChange(hour);
      }}
    >
      <SelectTrigger size="sm" variant="ghost" aria-label={label}>
        <SelectValue>{title(value)}</SelectValue>
      </SelectTrigger>
      <SelectPopup>
        {Array.from({ length: 24 }, (_, hour) => (
          <SelectItem key={hour} value={hour}>
            {title(hour)}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

export function AutomationWhen({
  draft,
  change,
  disabled,
  offersOnce,
  offersHours,
  timeZone,
}: {
  draft: AutomationDraft;
  change: (next: Partial<AutomationDraft>) => void;
  disabled: boolean;
  offersOnce: boolean;
  offersHours: boolean;
  timeZone: string | undefined;
}) {
  const { scheduleMode, hours } = draft;
  const minutes = Number(draft.intervalMinutes);
  const { unit, amount } =
    draft.interval ??
    (minutes > 0 && minutes % 60 === 0
      ? { unit: "hours", amount: String(minutes / 60) }
      : { unit: "minutes", amount: draft.intervalMinutes });
  const setIntervalField = (value: string, nextUnit: "minutes" | "hours") => {
    if (!/^\d*\.?\d*$/.test(value)) return;
    change({
      interval: { amount: value, unit: nextUnit },
      intervalMinutes: nextUnit === "hours" && value ? String(Number(value) * 60) : value,
    });
  };
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-medium text-muted-foreground">When</h3>
      <ToggleGroup
        disabled={disabled}
        aria-label="When"
        value={[scheduleMode]}
        onValueChange={(values) => {
          const mode = values[0];
          if (mode === "interval" || mode === "fixed" || mode === "once")
            change({ scheduleMode: mode });
        }}
      >
        <Toggle value="interval">Every …</Toggle>
        <Toggle value="fixed">At a time</Toggle>
        {offersOnce && <Toggle value="once">Once</Toggle>}
      </ToggleGroup>
      {scheduleMode === "interval" ? (
        <div className="flex items-center gap-2">
          <div className="w-24">
            <Input
              size="sm"
              inputMode="decimal"
              disabled={disabled}
              nativeInput
              aria-label="Every"
              value={amount}
              onChange={(event) => setIntervalField(event.target.value, unit)}
            />
          </div>
          <div>
            <Select
              disabled={disabled}
              value={unit}
              onValueChange={(next) => {
                if (next === "minutes" || next === "hours") setIntervalField(amount, next);
              }}
            >
              <SelectTrigger size="sm" aria-label="Interval unit">
                <SelectValue>{unit}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="minutes">minutes</SelectItem>
                <SelectItem value="hours">hours</SelectItem>
              </SelectPopup>
            </Select>
          </div>
        </div>
      ) : scheduleMode === "fixed" ? (
        <>
          <div className="flex items-center gap-2">
            <div className="w-36">
              <Input
                type="time"
                size="sm"
                aria-label="Run at"
                disabled={disabled}
                nativeInput
                value={draft.timeOfDay}
                onChange={(event) => change({ timeOfDay: event.target.value })}
              />
            </div>
            {timeZone}
          </div>
          <ToggleGroup
            disabled={disabled}
            multiple
            variant="outline"
            size="compact"
            aria-label="Days to run"
            value={[...draft.weekdays].map(String)}
            onValueChange={(values) => {
              if (values.length) change({ weekdays: new Set(values.map(Number)) });
            }}
          >
            {[1, 2, 3, 4, 5, 6, 0].map((day) => (
              <Toggle key={day} value={String(day)}>
                {weekdayShortLabel(day)}
              </Toggle>
            ))}
          </ToggleGroup>
        </>
      ) : (
        <>
          <Input
            type="datetime-local"
            size="sm"
            disabled={disabled}
            nativeInput
            aria-label="Run once"
            value={draft.runAt}
            onChange={(event) => change({ runAt: event.target.value })}
          />
          Your local time
        </>
      )}
      {offersHours && (scheduleMode === "interval" || hours) && (
        <div className="flex flex-wrap items-center gap-1">
          <label className="flex items-center gap-2">
            <Switch
              size="sm"
              disabled={disabled}
              checked={!!hours}
              onCheckedChange={(on) => change({ hours: on ? { from: 7, until: 22 } : null })}
            />
            Limit hours
          </label>
          {hours && (
            <>
              <span className="flex flex-wrap items-center">
                from{" "}
                <Hour
                  disabled={disabled}
                  label="From"
                  value={hours.from}
                  onChange={(from) => change({ hours: { ...hours, from } })}
                />{" "}
                until{" "}
                <Hour
                  disabled={disabled}
                  label="Until"
                  value={hours.until}
                  onChange={(until) => change({ hours: { ...hours, until } })}
                />
              </span>
              <span className="text-muted-foreground">
                {timeZone ?? "Machine time"}
                {hours.until < hours.from ? " · overnight" : ""}
              </span>
              {hours.from === hours.until && (
                <span className="text-destructive">Choose two different hours.</span>
              )}
            </>
          )}
        </div>
      )}
      <p className="text-muted-foreground">{startsLabel(draft)}</p>
    </div>
  );
}
