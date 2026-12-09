"""MyLofi backend package.

An explicit package marker matters: without it the source tree is a namespace
package, and tools such as mypy can map the same file to two module names
(``app.api.v1.routes`` and ``api.v1.routes``) and abort the whole run.
"""
