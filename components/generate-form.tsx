"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";

function SubmitButton({ stepCount }: { stepCount: number }) {
    const { pending } = useFormStatus();
    return (
        <div className="flex flex-wrap items-center gap-3">
            <button
                type="submit"
                disabled={pending || stepCount === 0}
                className="rounded-full bg-yellow-300 px-5 py-2 text-sm font-bold text-black hover:bg-yellow-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
                {pending
                    ? `Running ${stepCount} step${stepCount === 1 ? "" : "s"}…`
                    : "Generate"}
            </button>
            <span
                role="status"
                aria-live="polite"
                className="text-sm text-zinc-500 dark:text-zinc-400"
            >
                {pending
                    ? "Please wait, this can take 10–30 seconds. Don't click again."
                    : stepCount === 0
                      ? "Add at least one step before generating."
                      : `This chain will run ${stepCount} step${stepCount === 1 ? "" : "s"} in order.`}
            </span>
        </div>
    );
}

export default function GenerateForm({
    action,
    chainId,
    stepCount,
    inputClass,
}: {
    action: (formData: FormData) => Promise<void>;
    chainId: string;
    stepCount: number;
    inputClass: string;
}) {
    const [url, setUrl] = useState("");
    const [broken, setBroken] = useState(false);
    const looksLikeUrl = /^https?:\/\//i.test(url.trim());

    return (
        <form action={action} className="mt-4 space-y-3">
            <input type="hidden" name="chain_id" value={chainId} />
            <input
                name="image_url"
                required
                type="url"
                value={url}
                onChange={(e) => {
                    setUrl(e.target.value);
                    setBroken(false);
                }}
                placeholder="https://example.com/image.jpg"
                className={inputClass}
            />
            {looksLikeUrl && !broken && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={url.trim()}
                    alt="Preview of the image you will generate from"
                    onError={() => setBroken(true)}
                    className="h-40 rounded-xl border border-zinc-300 object-cover dark:border-zinc-700"
                />
            )}
            {looksLikeUrl && broken && (
                <p className="text-sm text-red-500">
                    This link doesn&apos;t load as an image. Check it before generating.
                </p>
            )}
            <SubmitButton stepCount={stepCount} />
        </form>
    );
}
