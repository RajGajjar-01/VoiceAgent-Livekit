from app.models.user import User
from app.repositories.conversation_repository import ConversationRepository


# SQLite binds UUID columns from uuid.UUID objects (Postgres also accepts strings), so tests pass ids as UUIDs.
async def _user(db, name):
    user = User(google_id=name, email=f"{name}@example.com")
    db.add(user)
    await db.commit()
    return user.id




async def _reply(repo, conversation_id, turn, total=1.0, stt=0.2, eot=0.3, llm=0.4, tts=0.1):
    return await repo.add_reply_metric(conversation_id, turn, total, stt, eot, llm, tts, 100, 20)


async def test_add_and_list_reply_metrics_for_user(db):
    repo = ConversationRepository(db)
    ALICE = await _user(db, "alice")
    conv = await repo.start(ALICE, "room-a")
    await _reply(repo, conv.id, 1)
    await _reply(repo, conv.id, 2, stt=None)

    rows = await repo.list_reply_metrics(ALICE)

    assert [(c.id, m.turn) for c, m in rows] == [(conv.id, 1), (conv.id, 2)]
    assert rows[1][1].stt is None


async def test_metrics_are_scoped_to_user(db):
    repo = ConversationRepository(db)
    ALICE, BOB = await _user(db, "alice"), await _user(db, "bob")
    conv = await repo.start(ALICE, "room-a")
    await _reply(repo, conv.id, 1)

    assert await repo.list_reply_metrics(BOB) == []
    assert await repo.get_reply_metrics(conv.id, str(BOB)) is None
    assert len(await repo.get_reply_metrics(conv.id, str(ALICE))) == 1


async def test_deleting_conversation_removes_its_metrics(db):
    repo = ConversationRepository(db)
    ALICE = await _user(db, "alice")
    conv = await repo.start(ALICE, "room-a")
    await _reply(repo, conv.id, 1)

    assert await repo.delete(conv.id, str(ALICE))

    assert await repo.list_reply_metrics(ALICE) == []


async def test_start_stores_pipeline_tags(db):
    repo = ConversationRepository(db)
    ALICE = await _user(db, "alice")
    conv = await repo.start(ALICE, "room-a", {"llm_model": "gpt-oss", "stt_provider": "deepgram:nova-3"})

    assert (conv.llm_model, conv.stt_provider, conv.tts_provider) == ("gpt-oss", "deepgram:nova-3", None)
