# @no-touch: no control of its own; the merging happens in the shop data pipeline, and the merged offer is an ordinary row
# @no-keyboard: no control of its own; the merging happens in the shop data pipeline, and the merged offer is an ordinary row
@duplicate-trades @no-touch @no-keyboard
Feature: A trade a shop lists twice
  As a buyer
  I want a trade that a shop lists more than once to show as one offer
  So that I don't see, cart or count the same offer twice (ADR-045)

  Scenario: The same Elytra listed twice is one row with the higher stock
    Given the shop "enchant" lists "1 Elytra with Mending and Unbreaking III for 7 Diamond blocks" twice, with stock 1 and 2
    When I search for "Elytra" in the want field
    Then 1 row of "Elytra" is listed
    And the stock of the "Elytra" row is 2

  # The feed leaves out what tells the books apart (their stored enchantments): merging them could hide an offer
  @error
  Scenario: Enchanted books the shop data cannot tell apart stay apart
    Given the shop "enchant" lists two enchanted books without enchantments for 5 Diamonds each
    When I search for "Enchanted book" in the want field
    Then 2 rows of "Enchanted book" are listed
