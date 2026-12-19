import {
  NumberField, NumberFieldDecrement, NumberFieldGroup, NumberFieldIncrement,
  NumberFieldInput, NumberFieldScrubArea,
} from "@/components/reui/number-field";
import { maxGuests } from "@/lib/pos";

export function GuestCount({ count, change }: { count: number; change: (value: number) => void }) {
  return (
    <div className="w-full max-w-48">
      <NumberField size="lg" value={count} min={1} max={maxGuests} step={1}
        onValueChange={(value) => {
          if (value !== null) change(Math.max(1, Math.min(maxGuests, Math.round(value))));
        }}>
        <NumberFieldScrubArea label="인원 (명)" />
        <NumberFieldGroup>
          <NumberFieldDecrement type="button" aria-label="인원 줄이기" />
          <NumberFieldInput inputMode="numeric" aria-label="인원" />
          <NumberFieldIncrement type="button" aria-label="인원 늘리기" />
        </NumberFieldGroup>
      </NumberField>
    </div>
  );
}
