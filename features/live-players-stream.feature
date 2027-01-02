# @no-touch: the stream has no control: what it brings are the Map view's player markers, tapped in shop-map-players' "On a phone a tap on an off-screen player's edge marker…"
# @no-keyboard: the stream has no control, and the player markers it moves are no tab stops (shop-map-players)
@no-touch @no-keyboard
Feature: Live player positions over a stream
  As a player watching the map
  I want player positions pushed to the page
  So that markers keep moving without the page polling the server every second

  Background:
    Given time runs on a controllable clock
    And the app is loaded with mock shop data

  @shop-map @players @stream
  Scenario: Player markers move with positions from the live stream
    Given the live stream sends "Alice" in the overworld at (100, 200)
    When I open the map of an overworld shop
    Then the map should show player marker for "Alice"
    When the live stream sends "Bob" in the overworld at (150, 250)
    Then the map should show player marker for "Bob"
    And the map should not show player marker for "Alice"
    And player positions should not have been polled

  @shop-map @players @stream @error
  Scenario: Player markers still show, polled, when the stream is unavailable
    Given the live stream is unavailable
    And there is a player "Bob" in the overworld at (100, 200)
    When I open the results map with the players online
    Then the map should show player marker for "Bob"

  @shop-map @players @stream
  Scenario: The stream closes while the page is hidden
    Given the live stream sends "Alice" in the overworld at (100, 200)
    When I open the map of an overworld shop
    Then the map should show player marker for "Alice"
    When the page is hidden
    Then the live stream should be closed
    When the page is shown again
    Then the live stream should reconnect
