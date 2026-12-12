COMPOSE ?= docker compose
# The same stack with the images built from this checkout (docker-compose.build.yml).
COMPOSE_BUILD ?= $(COMPOSE) -f docker-compose.yml -f docker-compose.build.yml

.DEFAULT_GOAL := help

.PHONY: help up up-build pull down restart build logs ps config nginx-test clean nuke

help:
	@echo "Targets:"
	@echo "  make up             - pull the published images (if needed), start the stack and wait until healthy"
	@echo "  make up-build       - the same with the images built from this checkout"
	@echo "  make pull           - pull the published images (CMS_IMAGE_TAG, default latest)"
	@echo "  make down           - stop the stack"
	@echo "  make build s=client - build the images from source (optionally one service)"
	@echo "  make restart s=...  - restart a service"
	@echo "  make logs s=strapi  - tail logs (default: all)"
	@echo "  make ps             - list running services"
	@echo "  make config         - validate docker-compose.yml and .env"
	@echo "  make nginx-test     - check the nginx config (nginx -t)"
	@echo "  make clean          - remove containers (keep volumes)"
	@echo "  make nuke           - remove containers AND volumes (destructive)"

up:
	$(COMPOSE) up -d --wait

up-build:
	$(COMPOSE_BUILD) up -d --build --wait

pull:
	$(COMPOSE) pull strapi client

down:
	$(COMPOSE) down

restart:
	$(COMPOSE) restart $(s)

build:
	$(COMPOSE_BUILD) build $(s)

logs:
	$(COMPOSE) logs -f --tail=200 $(s)

ps:
	$(COMPOSE) ps

config:
	$(COMPOSE) config -q

# Upstreams use `resolve`, so client/strapi don't have to be running.
nginx-test:
	$(COMPOSE) run --rm --no-deps proxy nginx -t

clean:
	$(COMPOSE) down

nuke:
	$(COMPOSE) down -v
