"""Pinned CPU competitors. No remote model code or model-specific access to ISO reports."""

MODELS = {
    "bolt": ("amazon/chronos-bolt-small", "a910a04544e1ca518777f0ebc30f0ca2a0ea08bb"),
    "timesfm": ("google/timesfm-2.5-200m-transformers", "5a9806b9b291fad9233b5249d88263f1846304d3"),
}


class Ensemble:
    def __init__(self, base, folders):
        from chronos import ChronosBoltPipeline
        from transformers import TimesFm2_5ModelForPrediction

        self.base = base
        self.bolt = ChronosBoltPipeline.from_pretrained(
            str(folders["bolt"]), device_map="cpu", local_files_only=True
        )
        self.timesfm = TimesFm2_5ModelForPrediction.from_pretrained(
            str(folders["timesfm"]), local_files_only=True
        ).eval()

    def competitors(self, values, length):
        import numpy as np
        import torch

        # Only fill holes in already observed histories. No targets or weather enter this path.
        data = np.asarray(values, dtype=np.float32)
        if length > 64 or length < 1:
            raise ValueError("Unsupported horizon")
        for row in data:
            known = np.flatnonzero(np.isfinite(row))
            if not len(known):
                raise ValueError("No observations")
            row[:] = np.interp(np.arange(len(row)), known, row[known])
        history = torch.from_numpy(data)
        context = ((history.shape[1] + 31) // 32) * 32
        with torch.inference_mode():
            q, _ = self.bolt.predict_quantiles(
                history, prediction_length=length, quantile_levels=[0.5]
            )
            point = self.timesfm(
                past_values=list(history.unbind()), forecast_context_len=context
            ).mean_predictions
        return {
            "bolt": q[:, :, 0].float().cpu().numpy(),
            "timesfm": point[:, :length].float().cpu().numpy(),
        }


def local_models(base, download):
    return Ensemble(
        base,
        {
            key: download(
                repo, revision=rev, allow_patterns=["config.json", "model.safetensors"], token=False
            )
            for key, (repo, rev) in MODELS.items()
        },
    )
