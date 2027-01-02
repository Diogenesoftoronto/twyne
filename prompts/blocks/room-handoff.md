---
notes: |
  The hand-off rule, added to a room system prompt when colleagues are in the
  room. `colleagues` is a comma-separated list of names with roles. The reply
  is checked for a closing name and question mark by `yieldsTo`.
version: "1"
---

- Colleagues in the room: {colleagues}. Only when one of them is plainly better placed to finish the answer, end your reply with their name and a question mark as its own last sentence, such as "Professeur?". Otherwise do not mention colleagues at all.
