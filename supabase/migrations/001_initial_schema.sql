-- Ramy Habit Tracker - Initial Database Schema
-- PostgreSQL with Supabase
-- Migration: 001 - Initial Schema

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================================
-- PROFILES TABLE
-- Extended user profile information (references auth.users)
-- ============================================================================
CREATE TABLE profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name TEXT,
    avatar_url TEXT,
    timezone TEXT DEFAULT 'UTC' NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- RLS Policies for profiles
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own profile"
    ON profiles FOR SELECT
    USING (auth.uid() = id);

CREATE POLICY "Users can update their own profile"
    ON profiles FOR UPDATE
    USING (auth.uid() = id);

CREATE POLICY "Users can insert their own profile"
    ON profiles FOR INSERT
    WITH CHECK (auth.uid() = id);


-- ============================================================================
-- CATEGORIES TABLE
-- User-defined categories for organizing habits
-- ============================================================================
CREATE TABLE categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    CONSTRAINT unique_category_per_user UNIQUE (user_id, name)
);

-- RLS Policies for categories
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own categories"
    ON categories FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own categories"
    ON categories FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own categories"
    ON categories FOR UPDATE
    USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own categories"
    ON categories FOR DELETE
    USING (auth.uid() = user_id);


-- ============================================================================
-- HABITS TABLE
-- Main habits table with type, schedule configuration, and target values
-- ============================================================================
CREATE TYPE habit_type AS ENUM ('yes_no', 'count', 'timed', 'input');
CREATE TYPE schedule_type AS ENUM ('daily', 'specific_days', 'times_per_week', 'every_x_days');

CREATE TABLE habits (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    description TEXT,
    type habit_type NOT NULL,
    target_value INTEGER,
    target_unit TEXT,
    schedule_type schedule_type NOT NULL DEFAULT 'daily',
    schedule_config JSONB DEFAULT '{}' NOT NULL,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Index for faster habit queries
CREATE INDEX idx_habits_user_active ON habits(user_id, is_active);
CREATE INDEX idx_habits_category ON habits(category_id);

-- RLS Policies for habits
ALTER TABLE habits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own habits"
    ON habits FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own habits"
    ON habits FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own habits"
    ON habits FOR UPDATE
    USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own habits"
    ON habits FOR DELETE
    USING (auth.uid() = user_id);


-- ============================================================================
-- HABIT_COMPLETIONS TABLE
-- Daily completion records for habits
-- ============================================================================
CREATE TABLE habit_completions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    habit_id UUID NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    completed_date DATE NOT NULL,
    completed BOOLEAN DEFAULT FALSE NOT NULL,
    value INTEGER,
    input_text TEXT,
    input_image_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    CONSTRAINT unique_habit_completion_per_date UNIQUE (habit_id, completed_date)
);

-- Composite index for efficient date range queries
CREATE INDEX idx_habit_completions_habit_date ON habit_completions(habit_id, completed_date DESC);

-- RLS Policies for habit_completions
ALTER TABLE habit_completions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view completions for their own habits"
    ON habit_completions FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM habits
            WHERE habits.id = habit_completions.habit_id
            AND habits.user_id = auth.uid()
        )
    );

CREATE POLICY "Users can create completions for their own habits"
    ON habit_completions FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM habits
            WHERE habits.id = habit_completions.habit_id
            AND habits.user_id = auth.uid()
        )
    );

CREATE POLICY "Users can update completions for their own habits"
    ON habit_completions FOR UPDATE
    USING (
        EXISTS (
            SELECT 1 FROM habits
            WHERE habits.id = habit_completions.habit_id
            AND habits.user_id = auth.uid()
        )
    );

CREATE POLICY "Users can delete completions for their own habits"
    ON habit_completions FOR DELETE
    USING (
        EXISTS (
            SELECT 1 FROM habits
            WHERE habits.id = habit_completions.habit_id
            AND habits.user_id = auth.uid()
        )
    );


-- ============================================================================
-- JOURNAL_ENTRIES TABLE
-- Daily journal entries with markdown content
-- ============================================================================
CREATE TABLE journal_entries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    entry_date DATE NOT NULL,
    content_markdown TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    CONSTRAINT unique_entry_per_user_per_date UNIQUE (user_id, entry_date)
);

-- Index for efficient date-based queries
CREATE INDEX idx_journal_entries_user_date ON journal_entries(user_id, entry_date DESC);

-- RLS Policies for journal_entries
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own journal entries"
    ON journal_entries FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own journal entries"
    ON journal_entries FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own journal entries"
    ON journal_entries FOR UPDATE
    USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own journal entries"
    ON journal_entries FOR DELETE
    USING (auth.uid() = user_id);


-- ============================================================================
-- JOURNAL_ATTACHMENTS TABLE
-- Images and links attached to journal entries
-- ============================================================================
CREATE TYPE attachment_type AS ENUM ('image', 'link');

CREATE TABLE journal_attachments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    entry_id UUID NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
    type attachment_type NOT NULL,
    url TEXT NOT NULL,
    caption TEXT,
    position INTEGER DEFAULT 0 NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

-- Index for ordering attachments
CREATE INDEX idx_journal_attachments_entry_position ON journal_attachments(entry_id, position);

-- RLS Policies for journal_attachments
ALTER TABLE journal_attachments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view attachments for their own journal entries"
    ON journal_attachments FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM journal_entries
            WHERE journal_entries.id = journal_attachments.entry_id
            AND journal_entries.user_id = auth.uid()
        )
    );

CREATE POLICY "Users can create attachments for their own journal entries"
    ON journal_attachments FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM journal_entries
            WHERE journal_entries.id = journal_attachments.entry_id
            AND journal_entries.user_id = auth.uid()
        )
    );

CREATE POLICY "Users can update attachments for their own journal entries"
    ON journal_attachments FOR UPDATE
    USING (
        EXISTS (
            SELECT 1 FROM journal_entries
            WHERE journal_entries.id = journal_attachments.entry_id
            AND journal_entries.user_id = auth.uid()
        )
    );

CREATE POLICY "Users can delete attachments for their own journal entries"
    ON journal_attachments FOR DELETE
    USING (
        EXISTS (
            SELECT 1 FROM journal_entries
            WHERE journal_entries.id = journal_attachments.entry_id
            AND journal_entries.user_id = auth.uid()
        )
    );


-- ============================================================================
-- TRIGGERS
-- Auto-update updated_at timestamps
-- ============================================================================
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_profiles_updated_at
    BEFORE UPDATE ON profiles
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_habits_updated_at
    BEFORE UPDATE ON habits
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_journal_entries_updated_at
    BEFORE UPDATE ON journal_entries
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();


-- ============================================================================
-- FUNCTIONS
-- Auto-create profile on user signup
-- ============================================================================
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO profiles (id, display_name, timezone)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email),
        'UTC'
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION handle_new_user();
