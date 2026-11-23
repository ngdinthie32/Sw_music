ALTER TABLE app.track_sources
    ADD COLUMN catalog_genre text,
    ADD CONSTRAINT track_sources_catalog_genre_check CHECK (
        catalog_genre IS NULL OR (provider = 'jamendo' AND catalog_genre IN (
            'electronic', 'jazz', 'rock', 'classical', 'relaxation', 'world',
            'pop', 'hiphop', 'metal', 'songwriter', 'soundtrack', 'lounge'
        ))
    );
