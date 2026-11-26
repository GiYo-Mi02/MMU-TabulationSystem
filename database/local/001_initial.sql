CREATE TABLE judges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200),
 url_token text UNIQUE NOT NULL, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE contestants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200),
 number integer NOT NULL CHECK(number>0), college text, sex text NOT NULL CHECK(sex IN ('Male','Female','Other')),
 age integer CHECK(age>0 AND age<150), photo_url text, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(number,sex)
);
CREATE TABLE rounds (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200),
 order_index integer UNIQUE, judge_target integer CHECK(judge_target>0), max_per_gender integer CHECK(max_per_gender>=0),
 advance_per_gender integer CHECK(advance_per_gender>=0), highlight_per_gender integer CHECK(highlight_per_gender>=0),
 participants_per_gender integer, advance_participants integer, highlight_participants integer,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE categories (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), round_id uuid NOT NULL REFERENCES rounds ON DELETE CASCADE,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200), description text,
 percentage numeric(5,2) NOT NULL CHECK(percentage>0 AND percentage<=100), order_index integer NOT NULL DEFAULT 0,
 judge_allocation integer CHECK(judge_allocation>0), is_open boolean NOT NULL DEFAULT false, is_convention boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE criteria (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), category_id uuid NOT NULL REFERENCES categories ON DELETE CASCADE,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200), max_points numeric(7,2) NOT NULL CHECK(max_points>0 AND max_points<=10000),
 order_index integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE contestant_scores (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contestant_id uuid NOT NULL REFERENCES contestants,
 judge_id uuid NOT NULL REFERENCES judges, criterion_id uuid NOT NULL REFERENCES criteria,
 score numeric(9,2) NOT NULL CHECK(score>=0), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(contestant_id,judge_id,criterion_id)
);
CREATE INDEX scores_judge ON contestant_scores(judge_id);
CREATE INDEX scores_criterion ON contestant_scores(criterion_id);
CREATE TABLE round_judges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), round_id uuid NOT NULL REFERENCES rounds ON DELETE CASCADE,
 judge_id uuid NOT NULL REFERENCES judges ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(round_id,judge_id)
);
CREATE TABLE category_judges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), category_id uuid NOT NULL REFERENCES categories ON DELETE CASCADE,
 judge_id uuid NOT NULL REFERENCES judges ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(category_id,judge_id)
);
CREATE INDEX categories_round ON categories(round_id);
CREATE INDEX criteria_category ON criteria(category_id);
CREATE INDEX rounds_judge ON round_judges(judge_id);
CREATE INDEX categories_judge ON category_judges(judge_id);
CREATE TABLE settings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key text UNIQUE NOT NULL, value text, updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO settings(key,value) VALUES ('is_locked','true'),('scores_visible','false'),('round_name','Main Round');
CREATE TABLE assistance_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), judge_id uuid NOT NULL REFERENCES judges ON DELETE CASCADE, judge_name text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','resolved','cancelled')),
 requested_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, resolved_by text, notes text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pending_assistance ON assistance_requests(judge_id) WHERE status='pending';
CREATE TABLE event_state (
 id boolean PRIMARY KEY DEFAULT true CHECK(id), generation uuid NOT NULL DEFAULT gen_random_uuid(),
 epoch integer NOT NULL DEFAULT 1, rubric_revision integer NOT NULL DEFAULT 1, revision bigint NOT NULL DEFAULT 1
);
INSERT INTO event_state(id) VALUES(true);
CREATE TABLE admin_users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text UNIQUE NOT NULL, password_hash text NOT NULL);
CREATE TABLE sessions (
 token_hash text PRIMARY KEY, role text NOT NULL CHECK(role IN ('admin','judge')), admin_id uuid REFERENCES admin_users ON DELETE CASCADE,
 judge_id uuid REFERENCES judges ON DELETE CASCADE, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE scorecards (
 judge_id uuid NOT NULL REFERENCES judges, contestant_id uuid NOT NULL REFERENCES contestants, round_id uuid NOT NULL REFERENCES rounds,
 revision integer NOT NULL DEFAULT 0, saved_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(judge_id,contestant_id,round_id)
);
CREATE TABLE score_requests (
 request_id uuid PRIMARY KEY, judge_id uuid NOT NULL REFERENCES judges, digest text NOT NULL, receipt jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE audit_log (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor text NOT NULL, action text NOT NULL, detail jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
