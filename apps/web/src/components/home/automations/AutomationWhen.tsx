/* oxlint-disable t3code/no-untranslated-copy -- English-only fork */
import { useState } from "react";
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
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const format = useClientSettings((settings) => settings.timestampFormat);
  const title = (hour: number) => formatTimeOfDay(`${hour}:00`, format);
  return (
    <Select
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
  offersOnce,
  offersHours,
  timeZone,
}: {
  draft: AutomationDraft;
  change: (next: Partial<AutomationDraft>) => void;
  offersOnce: boolean;
  offersHours: boolean;
  timeZone: string | undefined;
}) {
  const { scheduleMode, hours } = draft;
  const [unit, setUnit] = useState(Number(draft.intervalMinutes) % 60 === 0 ? "hours" : "minutes");
  const factor = unit === "hours" ? 60 : 1;
  const interval = draft.intervalMinutes ? String(Number(draft.intervalMinutes) / factor) : "";
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-medium text-muted-foreground">When</h3>
      <ToggleGroup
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
              type="number"
              nativeInput
              min={1 / factor}
              step="any"
              aria-label="Every"
              value={interval}
              onChange={(event) =>
                change({
                  intervalMinutes: event.target.value
                    ? String(Number(event.target.value) * factor)
                    : "",
                })
              }
            />
          </div>
          <div>
            <Select
              value={unit}
              onValueChange={(next) => {
                if (!next) return;
                setUnit(next);
                change({
                  intervalMinutes: interval
                    ? String(Number(interval) * (next === "hours" ? 60 : 1))
                    : "",
                });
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
                nativeInput
                value={draft.timeOfDay}
                onChange={(event) => change({ timeOfDay: event.target.value })}
              />
            </div>
            {timeZone}
          </div>
          <ToggleGroup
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
                  label="From"
                  value={hours.from}
                  onChange={(from) => change({ hours: { ...hours, from } })}
                />{" "}
                until{" "}
                <Hour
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
