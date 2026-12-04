"""``fractal-predict <file of the predict request> <file of the answer>``."""

import sys
from pathlib import Path

from fractal_spec.models.task.common import PredictRequest

from fractal_predictor import predict


def main() -> None:
    request_file, answer_file = sys.argv[1:3]
    request = PredictRequest.model_validate_json(Path(request_file).read_text())
    Path(answer_file).write_text(predict(request).model_dump_json(indent=2) + "\n")
