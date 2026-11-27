-- Dodge Run schema (MySQL 5.7+/MariaDB 10.3+). The server runs this on start-up,
-- so you do not need to import it by hand.

CREATE TABLE IF NOT EXISTS players (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username        VARCHAR(24)  NOT NULL,
  username_lower  VARCHAR(24)  NOT NULL,
  email           VARCHAR(190) NULL,
  email_lower     VARCHAR(190) NULL,
  pass_hash       VARCHAR(255) NULL,
  is_guest        TINYINT(1)   NOT NULL DEFAULT 1,
  coins           BIGINT UNSIGNED NOT NULL DEFAULT 0,
  diamonds        INT UNSIGNED NOT NULL DEFAULT 0,
  best_score      BIGINT UNSIGNED NOT NULL DEFAULT 0,
  total_runs      INT UNSIGNED NOT NULL DEFAULT 0,
  total_distance  BIGINT UNSIGNED NOT NULL DEFAULT 0,
  total_coins     BIGINT UNSIGNED NOT NULL DEFAULT 0,
  skin            VARCHAR(32)  NOT NULL DEFAULT 'sayf',
  owned_skins     TEXT         NOT NULL,
  upgrades        TEXT         NOT NULL,
  daily_streak    INT UNSIGNED NOT NULL DEFAULT 0,
  last_daily      CHAR(10)     NULL,
  token_version   INT UNSIGNED NOT NULL DEFAULT 0,
  created_at      BIGINT UNSIGNED NOT NULL,
  updated_at      BIGINT UNSIGNED NOT NULL,
  UNIQUE KEY uq_username (username_lower),
  UNIQUE KEY uq_email (email_lower),
  KEY idx_best (best_score)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS runs (
  id          CHAR(32)     NOT NULL PRIMARY KEY,
  player_id   INT UNSIGNED NOT NULL,
  started_at  BIGINT UNSIGNED NOT NULL,
  ended_at    BIGINT UNSIGNED NULL,
  score       BIGINT UNSIGNED NOT NULL DEFAULT 0,
  coins       INT UNSIGNED NOT NULL DEFAULT 0,
  diamonds    INT UNSIGNED NOT NULL DEFAULT 0,
  distance    INT UNSIGNED NOT NULL DEFAULT 0,
  revives     INT UNSIGNED NOT NULL DEFAULT 0,
  status      VARCHAR(10)  NOT NULL DEFAULT 'active',
  KEY idx_player (player_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
