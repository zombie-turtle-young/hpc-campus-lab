"""Bootstrap the lab's one upstream model in Open WebUI 0.14.3."""

PORT = 18745
MEMBERS = ("brain01", "brain02", "signal01", "signal02")


def provision(request, token, logins, model):
    """Grant only the four verified accounts read access before opening the proxy."""
    if not set(MEMBERS).issubset(logins):
        raise RuntimeError("Missing WebUI lab accounts")

    # Resolve immutable IDs through the admin API. Never forward account passwords.
    users = {}
    page = 1
    while True:
        result = request(PORT, f"/api/v1/users/?archived=false&page={page}", token=token)
        previous = len(users)
        users.update((u["email"].lower(), u) for u in result["users"])
        if len(users) >= result["total"]:
            break
        if len(users) == previous:
            raise RuntimeError("Incomplete WebUI user directory")
        page += 1

    admin = users.get("admin@hpc.lab", {})
    if admin.get("role") != "admin":
        raise RuntimeError("Invalid WebUI administrator")
    grants = []
    for name in MEMBERS:
        user = users.get(name + "@hpc.lab", {})
        if user.get("role") != "user" or user.get("archived_at") is not None:
            raise RuntimeError("Invalid WebUI lab member " + name)
        grants.append(dict(principal_type="user", principal_id=user["id"], permission="read"))

    def registered_model():
        rows = request(PORT, "/api/v1/models/all", token=token)
        row = next((r for r in rows if r["id"] == model), None)
        if row and (row["user_id"] != admin["id"] or row["base_model_id"] or not row["is_active"]):
            raise RuntimeError("Unexpected WebUI model owner, alias, or disabled state")
        return row

    def matches(row):
        if not row:
            return False
        actual = {(a["principal_type"], a["principal_id"], a["permission"]) for a in row["access_grants"]}
        expected = {("user", a["principal_id"], "read") for a in grants}
        return actual == expected and len(expected) == len(MEMBERS)

    if not matches(registered_model()):
        # This API creates a missing base-model record and updates only its grants.
        request(PORT, "/api/v1/models/model/access/update",
                dict(id=model, name=model, access_grants=grants), token, 15)
        if not matches(registered_model()):
            raise RuntimeError("WebUI did not persist the four read grants")
    return True
