#!/usr/bin/env bash
set -e

# On first startup, create the database and client user
psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER}" --dbname "${POSTGRES_DB}" <<-EOSQL
    CREATE USER ${DATABASE_USER} WITH PASSWORD '${DATABASE_PASSWORD}';
    CREATE DATABASE ${DATABASE_NAME} OWNER ${DATABASE_USER};

    \c ${DATABASE_NAME}
    CREATE EXTENSION IF NOT EXISTS pgcrypto;
EOSQL
