PYTHON ?= python3
CITY ?=
AREA ?=
SET ?=

.PHONY: help setup check dev city shots bench probe spatial flowtest scorecard release

help:
	@echo "Targets: setup check dev city shots bench probe spatial flowtest scorecard release"

setup:
	$(PYTHON) tools/task.py setup

check:
	$(PYTHON) tools/task.py check

dev:
	$(PYTHON) tools/task.py dev --city "$(CITY)"

city:
	$(PYTHON) tools/task.py city --city "$(CITY)" --area "$(AREA)"

shots:
	$(PYTHON) tools/task.py shots --city "$(CITY)" --set "$(SET)"

bench:
	$(PYTHON) tools/task.py bench --city "$(CITY)"

probe:
	$(PYTHON) tools/task.py probe --city "$(CITY)"

spatial:
	$(PYTHON) tools/task.py spatial --city "$(CITY)"

flowtest:
	$(PYTHON) tools/task.py flowtest --city "$(CITY)"

scorecard:
	$(PYTHON) tools/task.py scorecard --city "$(CITY)" --area "$(AREA)"

release:
	$(PYTHON) tools/task.py release
