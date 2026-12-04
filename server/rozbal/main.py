"""Production entry point: `uvicorn rozbal.main:app`."""

import logging

from .app import create_app
from .config import Settings
from .storage import storage_from_env

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

app = create_app(Settings.from_env(), storage_from_env())
