# @no-error: the altitude's zoom has no failure of its own: a feed that stops answering holds the last position, and with it the zoom (live-navigation's "While the map server does not answer the last position holds…")
@no-error
Feature: Zoom Behavior
  As a player navigating to shops
  I want the map to zoom automatically based on my altitude
  So that I see appropriate detail when on the ground and overview when high up

  The altitude → zoom mapping (Y=63 → zoom 2, Y=300 → zoom -3, linear in
  between) is unit-tested in src/routing/navigation-helpers.test.ts; these
  scenarios check that the navigation map follows it.

  Background:
    Given the app is loaded with shops in the overworld
    And I have items in my cart
    And I start navigation as "TestPlayer"

  @zoom @height
  Scenario Outline: Follow mode zooms by the player's altitude
    When player is at position (100, <y>, 200)
    Then the map should be at zoom level <zoom>

    Examples:
      | y   | zoom |
      | 64  | 2    |
      | 300 | -3   |

  @zoom @follow
  Scenario: Follow mode centers on player
    When the player moves to (200, 300)
    Then the map should be centered on the player position

  @zoom @manual
  Scenario: Manual mode preserves user zoom
    Given I am in manual mode
    And I manually zoom to level -1
    When player position updates
    Then the map should stay at zoom -1
    And the map should not re-center

  # A zoom of mine hands the map over (ADR-065), whatever the gesture: climbing
  # to Y=300 would zoom a followed map out to -3
  @zoom @manual @touch
  Scenario: On a phone a pinch hands the zoom to me: climbing high no longer zooms the map out
    When I pinch the navigation map to level 0
    Then the follow toggle button should show manual mode
    When player is at position (100, 300, 200)
    Then the map stays at zoom 0 as the player walks on

  @zoom @manual @keyboard
  Scenario: A zoom by key hands the zoom to me: climbing high no longer zooms the map out
    When I zoom the navigation map out with the "-" key
    Then the follow toggle button should show manual mode
    When player is at position (100, 300, 200)
    Then the map stays at zoom 1 as the player walks on
