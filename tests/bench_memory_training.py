"""Run the v0.5 benchmark in a temporary SQLite database."""
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from core import db
from memory import evaluator, trainer


def main():
    with tempfile.TemporaryDirectory() as root, db.isolated(Path(root) / 'memory-benchmark.sqlite'):
        evaluator._seed_benchmark_db()
        result = trainer.run_autonomous_training_cycle(mode='benchmark', intensity='high')
    before = result['before_metrics']
    after = result['after_metrics']
    live = result['live_before']
    fixed = result['blind_spots_fixed']
    rate = fixed / len(live['blind_spots']) if live['blind_spots'] else 1.0
    print(f"cases={before['total_cases']} Recall@5={before['recall_at_5']:.3f}->{after['recall_at_5']:.3f}")
    print(f"MRR={before['mrr']:.3f}->{after['mrr']:.3f} implicit_slot_acc={before['implicit_slot_acc']:.3f}->{after['implicit_slot_acc']:.3f}")
    print(f"taboo_safety_rate={before['taboo_safety_rate']:.3f}->{after['taboo_safety_rate']:.3f} live_blind_spot_fix_rate={rate:.3f} ({fixed}/{len(live['blind_spots'])})")
    print(f"promoted={result['promoted']} weight_version={result['weight_version']}")


if __name__ == '__main__':
    main()
