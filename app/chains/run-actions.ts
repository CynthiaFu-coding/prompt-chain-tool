"use server";

import { revalidatePath } from "next/cache";
import { GoogleGenAI } from "@google/genai";
import { requireAdmin } from "@/utils/require-admin";

// 和 MEMEify 一样：第一个模型慢或繁忙时，自动换下一个更轻的模型
const MODELS = ["gemini-3.8-flash", "gemini-flash-latest", "gemini-flash-lite-latest"];
const CALL_TIMEOUT_MS = 20000;

function isBusyError(e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return (
        msg.includes("503") ||
        msg.includes("429") ||
        msg.includes("504") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("DEADLINE_EXCEEDED")
    );
}

async function generateWithFallback<T>(
    call: (model: string) => Promise<T>,
    limit: number,
): Promise<T> {
    let lastErr: unknown;
    for (const model of MODELS) {
        // 不超过 Vercel 的 60 秒限制：剩余时间不够再试一次就停
        if (lastErr && Date.now() + CALL_TIMEOUT_MS > limit) break;
        try {
            return await call(model);
        } catch (e) {
            lastErr = e;
            if (!isBusyError(e)) throw e;
        }
    }
    throw lastErr;
}
export async function runChain(formData: FormData) {
    const { supabase } = await requireAdmin();
    const chainId = String(formData.get("chain_id") ?? "").trim();
    const imageUrl = String(formData.get("image_url") ?? "").trim();
    if (!chainId || !imageUrl) return;

    const { data: steps } = await supabase
        .from("prompt_chain_steps")
        .select("id, step_order, instruction")
        .eq("chain_id", chainId)
        .order("step_order", { ascending: true });

    const limit = Date.now() + 55000;
    const outputs: { step: number; instruction: string; output: string }[] = [];
    let finalOutput = "";

    try {
        if (!steps || steps.length === 0) {
            throw new Error("This chain has no steps.");
        }
        if (!process.env.GEMINI_API_KEY) {
            throw new Error("GEMINI_API_KEY is not set.");
        }

        // 下载图片，转成 base64 给 Gemini 看
        const imgRes = await fetch(imageUrl, {
            signal: AbortSignal.timeout(15000),
        });
        if (!imgRes.ok) {
            throw new Error(`Could not download image (${imgRes.status}).`);
        }
        const mimeType = imgRes.headers.get("content-type") ?? "image/jpeg";
        const base64 = Buffer.from(await imgRes.arrayBuffer()).toString("base64");

        const ai = new GoogleGenAI({
            apiKey: process.env.GEMINI_API_KEY,
            httpOptions: { timeout: CALL_TIMEOUT_MS },
        });

        for (let i = 0; i < steps.length; i++) {
            const s = steps[i];
            const previous = outputs
                .map((o) => `Result of step ${o.step}:\n${o.output}`)
                .join("\n\n");
            const prompt = previous
                ? `${previous}\n\nNow do step ${i + 1}:\n${s.instruction}`
                : s.instruction;

            const res = await generateWithFallback(
                (model) =>
                ai.models.generateContent({
                    model,
                    contents: [
                        {
                            role: "user",
                            // 只在第 1 步给 AI 看图；后面的步骤用上一步的文字结果，更快
                            parts:
                                i === 0
                                    ? [
                                          { inlineData: { mimeType, data: base64 } },
                                          { text: prompt },
                                      ]
                                    : [{ text: prompt }],
                        },
                    ],
                }),
                limit,
            );

            const text = (res.text ?? "").trim();
            outputs.push({ step: i + 1, instruction: s.instruction, output: text });
            finalOutput = text;
        }
    } catch (e) {
        const raw = e instanceof Error ? e.message : String(e);
        finalOutput =
            raw.includes("DEADLINE_EXCEEDED") || raw.includes("504")
                ? "Error: The AI took too long to answer. Please try again."
                : `Error: ${raw}`;
    }

    await supabase.from("prompt_chain_runs").insert({
        chain_id: chainId,
        image_url: imageUrl,
        step_outputs: outputs,
        final_output: finalOutput,
    });

    revalidatePath(`/chains/${chainId}`);
}

export async function deleteRun(formData: FormData) {
    const { supabase } = await requireAdmin();
    const id = String(formData.get("id") ?? "").trim();
    const chainId = String(formData.get("chain_id") ?? "").trim();
    if (!id) return;

    await supabase.from("prompt_chain_runs").delete().eq("id", id);
    revalidatePath(`/chains/${chainId}`);
}