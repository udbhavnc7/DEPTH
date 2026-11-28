import pytest

from depth import config




@pytest.fixture(scope="session")
def engine():
    if not (config.INDEX_DIR / "meta.json").exists():
        pytest.skip("index not built; run `depth fetch && depth build`")
    from depth.retrieval.engine import get_engine

    return get_engine()
