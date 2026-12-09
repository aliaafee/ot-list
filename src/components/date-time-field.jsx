import { useId } from "react";
import { twMerge } from "tailwind-merge";

import {
    fromHospitalInput,
    hospitalNowInput,
    toHospitalInput,
} from "@/utils/dates";

/**
 * DateTimeField - A moment, entered and shown on the hospital's clock.
 *
 * Holds a stored UTC timestamp. The browser's datetime-local input has no zone,
 * so the value is converted here with the hospital's offset (the app setting),
 * never the browser's. See "Time zone" in the README.
 *
 * @param {string} label
 * @param {string} value - a stored timestamp, or ""
 * @param {function} onChange - called with the new timestamp, or ""
 * @param {boolean} [nowButton] - offer "Now"
 * @param {boolean} [error]
 * @param {string} [className]
 */
export default function DateTimeField({
    label,
    value,
    onChange,
    nowButton = true,
    error = false,
    className,
    disabled = false,
}) {
    const id = useId();
    return (
        <div className={twMerge("flex flex-col", className)}>
            <label htmlFor={id} className="text-xs text-left text-gray-700">
                {label}
            </label>
            <div className="flex gap-1">
                <input
                    id={id}
                    type="datetime-local"
                    value={toHospitalInput(value)}
                    onChange={(e) =>
                        onChange(fromHospitalInput(e.target.value))
                    }
                    disabled={disabled}
                    aria-invalid={!!error || undefined}
                    className={twMerge(
                        "w-full rounded p-1 bg-white border border-gray-200",
                        !!error && "border-red-500 bg-red-50",
                    )}
                />
                {nowButton && !disabled && (
                    <button
                        type="button"
                        className="text-xs px-2 rounded border border-gray-300 hover:bg-gray-200"
                        onClick={() =>
                            onChange(fromHospitalInput(hospitalNowInput()))
                        }
                    >
                        Now
                    </button>
                )}
                {!!value && !disabled && (
                    <button
                        type="button"
                        className="text-xs px-2 rounded border border-gray-300 hover:bg-gray-200"
                        title="Clear"
                        onClick={() => onChange("")}
                    >
                        &times;
                    </button>
                )}
            </div>
        </div>
    );
}
