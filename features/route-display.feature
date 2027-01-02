Feature: Route Display
  As a player planning a shopping trip
  I want to see my optimized route
  So that I know where to go and what to buy

  Background:
    Given the app is loaded with mock shop data

  # ============================================================================
  # Route Timeline
  # ============================================================================

  @route @timeline
  Scenario: Timeline lists the stops nearest first, from spawn
    Given I add an overworld shop at (800, 400) to my cart
    And I add a trade for "Diamond" quantity 5 to my cart
    And I add an overworld shop at (100, 200) to my cart
    When I open the navigate tab
    Then the timeline's stops should be "Overworld Shop", "Diamond Dealer", "Far Overworld Shop"

  # The timeline is redrawn in place: buying a stop by keyboard leaves the focus on the stop now in its place
  @route @timeline @keyboard
  Scenario: Buying a stop by keyboard keeps the focus in the route
    Given I have 3 items from different shops in my cart
    When I open the navigate tab
    And I press Enter on the first stop's dot
    Then I should see 2 stops in the timeline
    And the first stop's dot has the focus

  @route @timeline
  Scenario: Timeline shows item details
    Given I add a trade for "Diamond" quantity 5 to my cart
    When I open the navigate tab
    # What to hand over and what you get at the stop, in all: give → get
    Then the timeline should show "10× Emerald → 5× Diamond"

  @route @timeline
  Scenario: Timeline shows both coordinate systems
    Given I add an overworld shop at (800, 400) to my cart
    When I open the navigate tab
    Then I should see overworld coords "800, 400"
    And I should see nether equivalent "100, 50"

  @route @timeline
  Scenario: Nether shop shows nether coords primary
    Given I add a nether shop at (100, 50) to my cart
    When I open the navigate tab
    Then I should see nether coords "100, 50"
    And I should see overworld equivalent "800, 400"


  # ============================================================================
  # Copying the Route
  # ============================================================================

  @route @copy
  Scenario: Copying the route as one chat message
    Given the browser can use the clipboard
    And I add an overworld shop at (100, 200) to my cart
    And I add a nether shop at (100, 50) to my cart
    When I open the navigate tab
    And I copy the route as "Chat"
    Then I should see the message "Copied 2 stops"
    And the clipboard should hold "Route: 1) 1× Diamond → 1× Emerald from TestOwner at 100, 64, 200; 2) 4× Emerald → 2× Blaze rod from NetherCoordsOwner at 100, 64, 50 in the Nether"

  @route @copy
  Scenario: Copying the coordinates of the stops left after buying one
    Given the browser can use the clipboard
    And I add an overworld shop at (100, 200) to my cart
    And I add a nether shop at (100, 50) to my cart
    When I open the navigate tab
    And I buy the first stop by its dot
    And I copy the route as "Coordinates"
    Then I should see the message "Copied 1 stop"
    And the clipboard should hold "1. 4× Emerald → 2× Blaze rod — Nether Coords Shop (NetherCoordsOwner): 100 64 50 nether (overworld 800 400)"

  @route @copy @keyboard @error
  Scenario: A route the browser won't copy shows selected, over the cart
    Given the browser refuses to copy
    And I add an overworld shop at (100, 200) to my cart
    And I add a nether shop at (100, 50) to my cart
    When I open the navigate tab
    And I copy the route as "Chat"
    Then the copy dialog should show "Route: 1) 1× Diamond → 1× Emerald from TestOwner at 100, 64, 200; 2) 4× Emerald → 2× Blaze rod from NetherCoordsOwner at 100, 64, 50 in the Nether", selected
    When I press "Escape"
    Then the copy dialog should be closed
    And the route's "Chat" copy button should have the focus

  # ============================================================================
  # Total Distance
  # ============================================================================

  # Distances from spawn (0, 0) along the route, in blocks: (100, 200) is 224 away,
  # (300, 400) 283 further, (800, 400) 500 further; the Nether figure is an eighth
  @route @distance
  Scenario: Shows total route distance, in the overworld and through the nether
    Given I add an overworld shop at (100, 200) to my cart
    And I add a trade for "Diamond" quantity 5 to my cart
    When I open the navigate tab
    Then the route distance should be 506 blocks, 63 through the nether

  # ADR-008: Nether (100, 50) is overworld (800, 400), the Far Overworld Shop's spot,
  # so the second stop adds nothing (not the 783 blocks between the raw numbers)
  @route @distance @nether
  Scenario: A nether shop at an overworld shop's spot adds no distance
    Given I add an overworld shop at (800, 400) to my cart
    And I add a nether shop at (100, 50) to my cart
    When I open the navigate tab
    Then the route distance should be 894 blocks, 112 through the nether

  @route @distance
  Scenario: Distance updates when cart changes
    Given I add an overworld shop at (100, 200) to my cart
    And I add a trade for "Diamond" quantity 5 to my cart
    When I open the navigate tab
    Then the route distance should be 506 blocks, 63 through the nether
    When I take the "Diamond Dealer" line out of the cart
    And I open the navigate tab
    Then the route distance should be 224 blocks, 28 through the nether

  # ============================================================================
  # Route Updates
  # ============================================================================

  @route @update
  Scenario: A stop added nearer the start comes first, and the route grows
    Given I add an overworld shop at (800, 400) to my cart
    When I open the navigate tab
    Then the route distance should be 894 blocks, 112 through the nether
    When I close the cart
    And I add an overworld shop at (100, 200) to my cart
    And I open the navigate tab
    Then the timeline's stops should be "Overworld Shop", "Far Overworld Shop"
    And the route distance should be 952 blocks, 119 through the nether

  @route @update
  Scenario: Route recalculates when item removed
    Given I have 3 items in my cart
    When I remove the middle item
    Then the route should have 2 items

  @route @update
  Scenario: Route recalculates when quantity changes to zero
    Given I have 2 items in my cart
    When I decrease one item's quantity to zero
    And I close and reopen the cart
    Then the route should have 1 item

  # ============================================================================
  # Click Navigation
  # ============================================================================

  @route @click
  Scenario: Click timeline stop opens the Map view on that stop's shop (when not navigating)
    Given I add an overworld shop at (800, 400) to my cart
    And navigation is not active
    When I click on a shop stop
    Then the Map view should open
    And the map shows "Far Overworld Shop" selected

  # The nearer Overworld Shop is bought first, by its dot: a tap on the Far Overworld Shop's row then shows that shop
  @route @click @touch
  Scenario: On a phone a tap on a stop's dot buys it, and a tap on a stop shows its shop in the Map view
    Given I add an overworld shop at (800, 400) to my cart
    And I add an overworld shop at (100, 200) to my cart
    When I tap the cart button
    And I tap the "Route" tab of the cart
    Then the timeline's stops should be "Overworld Shop", "Far Overworld Shop"
    And the dots of the route's stops should be at least 44 pixels tall
    When I tap the dot of the stop "Overworld Shop"
    Then the timeline's stops should be "Far Overworld Shop"
    When I tap the stop "Far Overworld Shop"
    Then the Map view should open
    And the map shows "Far Overworld Shop" selected

  # The cart gives way to the stop's map and comes back as it was
  @route @click @keyboard
  Scenario: Closing a stop's map brings the cart back with the focus on that stop
    Given I have 3 items from different shops in my cart
    When I open the navigate tab
    And I press Enter on the last stop
    Then the Map view should open
    When I go back in the browser
    Then the cart dialog is open again, the focus on the last stop

  @route @click
  Scenario: Clicking a route marker buys the stop: off the cart, the map stays open
    Given I am actively navigating
    When I click on a shop stop
    Then the cart is empty: the stop was bought
    And the map should stay open

  # Navigation starts again with what is left in the cart
  @route @click
  Scenario: Stops bought one after another stay off the cart
    Given I am actively navigating to 2 shops
    And I click the route marker of an open stop
    When I close and reopen the navigation dialog
    And I click the route marker of an open stop
    Then the cart is empty: the stop was bought
