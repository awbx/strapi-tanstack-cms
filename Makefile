COMPOSE ?= docker compose

.DEFAULT_GOAL := help

.PHONY: help up down restart build logs ps clean nuke

help:
	@echo "Targets:"
	@echo "  make up            - build (if needed) and start the stack"
	@echo "  make down          - stop the stack"
	@echo "  make build s=client- rebuild images (optionally one service)"
	@echo "  make restart s=...  - restart a service"
	@echo "  make logs s=strapi  - tail logs (default: all)"
	@echo "  make ps             - list running services"
	@echo "  make clean          - remove containers (keep volumes)"
	@echo "  make nuke           - remove containers AND volumes (destructive)"

up:
	$(COMPOSE) up -d --build

down:
	$(COMPOSE) down

restart:
	$(COMPOSE) restart $(s)

build:
	$(COMPOSE) build $(s)

logs:
	$(COMPOSE) logs -f --tail=200 $(s)

ps:
	$(COMPOSE) ps

clean:
	$(COMPOSE) down

nuke:
	$(COMPOSE) down -v
